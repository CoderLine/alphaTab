import { type OggOutputPacket, parseOggStream, writeOggStream } from './OggPages';
import { EndOfPacketError, ilog, PacketBitReader, PacketBitWriter } from './VorbisBits';
import {
    parseIdentification,
    parseSetup,
    type SetupCodebook,
    UnsupportedVorbisError,
    type VorbisSetupHeader,
    validateComment
} from './VorbisHeaders';
import { assignCodewords, CodewordDecoder, huffmanLengths, InvalidCodewordError, reverseCode } from './VorbisHuffman';
import { AmbiguousPacketError, PacketSymbols, readPacketSymbols } from './VorbisPacketSymbols';

/** How a codebook's codeword lengths are stored in the repacked setup header (spec §3.2.1). */
export type CodebookEncoding = 'original' | 'sparse' | 'dense' | 'ordered';

/** Byte sizes of the parts of one Ogg Vorbis stream. */
export interface VorbisStreamSizes {
    total: number;
    identification: number;
    comment: number;
    setup: number;
    audio: number;
    /** Ogg page headers and lacing tables. */
    paging: number;
}

/** Details of a successful repack. */
export interface RepackStats {
    before: VorbisStreamSizes;
    after: VorbisStreamSizes;
    audioPackets: number;
    encodings: Record<CodebookEncoding, number>;
    /** Codebooks no audio packet reads from. */
    unreadCodebooks: number;
    /** Codebooks with exactly one entry read; stored with a second, never-read entry to keep the tree complete. */
    singleEntryCodebooks: number;
}

/**
 * Outcome of {@link tryRepackVorbisStream}. When `repacked` is false, `data` is the input itself
 * and `reason` says why it was left unchanged.
 */
export type RepackResult =
    | { repacked: true; data: Uint8Array; stats: RepackStats }
    | { repacked: false; data: Uint8Array; reason: string };

/**
 * Re-encodes one Ogg Vorbis logical stream with codebooks fitted to the symbols the stream uses and a
 * minimal comment header. The result is a standard Ogg Vorbis stream that decodes to the same PCM
 * as the input; every page completes the same packets with the same granule position as in the
 * input, so demuxers derive the same start and end trimming. Never throws; returns the input unchanged if it cannot be repacked safely or the
 * repacked stream would not be smaller.
 */
export function repackVorbisStream(ogg: Uint8Array): Uint8Array {
    return tryRepackVorbisStream(ogg).data;
}

/** Like {@link repackVorbisStream}, but reports why a stream was left unchanged. Never throws. */
export function tryRepackVorbisStream(ogg: Uint8Array): RepackResult {
    try {
        return repack(ogg);
    } catch (e) {
        let reason: string;
        if (e instanceof EndOfPacketError) {
            reason = 'audio packet ends before the decoder stops reading';
        } else if (e instanceof InvalidCodewordError) {
            reason = 'audio packet contains an invalid codeword';
        } else if (e instanceof UnsupportedVorbisError || e instanceof AmbiguousPacketError) {
            reason = e.message;
        } else {
            reason = `invalid stream: ${(e as Error).message}`;
        }
        return { repacked: false, data: ogg, reason };
    }
}

const headerMagic = [0x76, 0x6f, 0x72, 0x62, 0x69, 0x73];
const codebookSync = 0x564342;

interface BookPlan {
    encoding: CodebookEncoding;
    lengths: Uint8Array;
}

function repack(ogg: Uint8Array): RepackResult {
    const stream = parseOggStream(ogg);
    const packets = stream.packets;
    if (packets.length < 4) {
        return { repacked: false, data: ogg, reason: 'stream has no audio packets' };
    }
    if (
        packets[0].page !== 0 ||
        !packets[0].endsPage ||
        !packets[2].endsPage ||
        packets[packets.length - 1].page !== stream.pageCount - 1
    ) {
        return { repacked: false, data: ogg, reason: 'unusual page layout' };
    }
    const id = parseIdentification(packets[0].data);
    validateComment(packets[1].data);
    const setupPacket = packets[2].data;
    const setup = parseSetup(setupPacket, id);

    const decoders: CodewordDecoder[] = [];
    for (const book of setup.codebooks) {
        const codes = assignCodewords(book.lengths);
        if (!codes) {
            throw new Error('Vorbis: overpopulated codebook');
        }
        decoders.push(new CodewordDecoder(book.lengths, codes));
    }

    const counts = setup.codebooks.map(b => new Float64Array(b.entries));
    const symbols: PacketSymbols[] = [];
    for (let p = 3; p < packets.length; p++) {
        const list = new PacketSymbols();
        readPacketSymbols(new PacketBitReader(packets[p].data), id, setup, decoders, list);
        for (let i = 0; i < list.length; i += 2) {
            const tag = list.data[i];
            if (tag >= 0) {
                counts[tag][list.data[i + 1]]++;
            }
        }
        symbols.push(list);
    }

    const plans = setup.codebooks.map((book, b) => planCodebook(book, counts[b]));
    const newSetupPacket = writeSetup(setupPacket, setup, plans);
    const newSetup = parseSetup(newSetupPacket, id);
    const newDecoders: CodewordDecoder[] = [];
    const writeCodes: Float64Array[] = [];
    for (let b = 0; b < plans.length; b++) {
        const lengths = newSetup.codebooks[b].lengths;
        const planned = plans[b].lengths;
        for (let e = 0; e < lengths.length; e++) {
            if (lengths[e] !== planned[e]) {
                throw new Error('Vorbis: rewritten codebook does not round-trip');
            }
        }
        const codes = assignCodewords(lengths);
        if (!codes) {
            throw new Error('Vorbis: rewritten codebook is overpopulated');
        }
        newDecoders.push(new CodewordDecoder(lengths, codes));
        const reversed = new Float64Array(codes.length);
        for (let e = 0; e < codes.length; e++) {
            reversed[e] = reverseCode(codes[e], lengths[e]);
        }
        writeCodes.push(reversed);
    }

    const audio: Uint8Array[] = [];
    for (let p = 0; p < symbols.length; p++) {
        const list = symbols[p];
        const w = new PacketBitWriter();
        for (let i = 0; i < list.length; i += 2) {
            const tag = list.data[i];
            const value = list.data[i + 1];
            if (tag < 0) {
                w.writeBits(value >>> 0, -tag);
            } else {
                w.writeBits(writeCodes[tag][value], newSetup.codebooks[tag].lengths[value]);
            }
        }
        const bytes = w.toBytes();
        const check = new PacketSymbols();
        readPacketSymbols(new PacketBitReader(bytes), id, newSetup, newDecoders, check);
        if (!check.equals(list)) {
            throw new Error('Vorbis: rewritten audio packet does not round-trip');
        }
        audio.push(bytes);
    }

    const out: OggOutputPacket[] = [];
    for (let p = 0; p < packets.length; p++) {
        const data = p === 0 ? packets[0].data : p === 1 ? minimalComment() : p === 2 ? newSetupPacket : audio[p - 3];
        out.push({ data, endsPage: packets[p].endsPage, granule: packets[p].pageGranule });
    }
    const result = writeOggStream(stream.serial, out);
    if (result === null) {
        return { repacked: false, data: ogg, reason: 'original page layout does not fit the repacked packets' };
    }
    if (result.length >= ogg.length) {
        return { repacked: false, data: ogg, reason: 'repacked stream is not smaller' };
    }

    const encodings: Record<CodebookEncoding, number> = { original: 0, sparse: 0, dense: 0, ordered: 0 };
    let unreadCodebooks = 0;
    let singleEntryCodebooks = 0;
    for (let b = 0; b < plans.length; b++) {
        encodings[plans[b].encoding]++;
        const used = usedEntries(counts[b]);
        if (used === 0) {
            unreadCodebooks++;
        } else if (used === 1) {
            singleEntryCodebooks++;
        }
    }
    return {
        repacked: true,
        data: result,
        stats: {
            before: measure(
                ogg.length,
                packets.map(p => p.data)
            ),
            after: measure(result.length, [packets[0].data, out[1].data, newSetupPacket, ...audio]),
            audioPackets: audio.length,
            encodings,
            unreadCodebooks,
            singleEntryCodebooks
        }
    };
}

function measure(total: number, packets: Uint8Array[]): VorbisStreamSizes {
    let audio = 0;
    for (let p = 3; p < packets.length; p++) {
        audio += packets[p].length;
    }
    const identification = packets[0].length;
    const comment = packets[1].length;
    const setup = packets[2].length;
    return {
        total,
        identification,
        comment,
        setup,
        audio,
        paging: total - identification - comment - setup - audio
    };
}

function usedEntries(counts: Float64Array): number {
    let used = 0;
    for (let e = 0; e < counts.length; e++) {
        if (counts[e] > 0) {
            used++;
        }
    }
    return used;
}

function payloadBits(counts: Float64Array, lengths: Uint8Array): number {
    let bits = 0;
    for (let e = 0; e < counts.length; e++) {
        bits += counts[e] * lengths[e];
    }
    return bits;
}

function lengthSectionBits(encoding: CodebookEncoding, lengths: Uint8Array): number {
    const entries = lengths.length;
    switch (encoding) {
        case 'dense':
            return 1 + 5 * entries;
        case 'sparse': {
            let used = 0;
            for (let e = 0; e < entries; e++) {
                if (lengths[e] > 0) {
                    used++;
                }
            }
            return 1 + entries + 5 * used;
        }
        default: {
            let bits = 5;
            let current = 0;
            let length = lengths[0];
            while (current < entries) {
                bits += ilog(entries - current);
                while (current < entries && lengths[current] === length) {
                    current++;
                }
                length++;
            }
            return bits;
        }
    }
}

/**
 * Chooses the codeword lengths and their storage for one codebook with the fewest setup plus audio
 * bits. Rebuilt books keep at least two used entries so that every decoder sees a complete
 * Huffman tree (avoiding the single-entry codebook special case of the spec errata).
 */
function planCodebook(book: SetupCodebook, counts: Float64Array): BookPlan {
    const entries = book.entries;
    const originalBits = book.lookupStartBit - book.startBit - 65 + payloadBits(counts, book.lengths);
    let best: BookPlan = { encoding: 'original', lengths: book.lengths };
    let bestBits = originalBits;
    if (entries < 2) {
        return best;
    }
    const consider = (encoding: CodebookEncoding, lengths: Uint8Array): void => {
        const bits = lengthSectionBits(encoding, lengths) + payloadBits(counts, lengths);
        if (bits < bestBits) {
            best = { encoding, lengths };
            bestBits = bits;
        }
    };

    const used = usedEntries(counts);
    const fitted = new Float64Array(counts);
    if (used === 0) {
        fitted[0] = 1;
        fitted[1] = 1;
    } else if (used === 1) {
        const only = counts.findIndex(c => c > 0);
        fitted[only === entries - 1 ? only - 1 : only + 1] = 1;
    }
    const lengths = huffmanLengths(fitted);
    consider('sparse', lengths);
    if (used === entries) {
        consider('dense', lengths);
    }

    const all = new Float64Array(entries);
    for (let e = 0; e < entries; e++) {
        all[e] = counts[e] * (entries + 1) + 1;
    }
    const allLengths = huffmanLengths(all);
    consider('dense', allLengths);
    const ordered = Uint8Array.from(allLengths).sort();
    consider('ordered', ordered);
    return best;
}

function writeSetup(original: Uint8Array, setup: VorbisSetupHeader, plans: BookPlan[]): Uint8Array {
    const w = new PacketBitWriter();
    w.writeBits(5, 8);
    for (const m of headerMagic) {
        w.writeBits(m, 8);
    }
    w.writeBits(setup.codebooks.length - 1, 8);
    for (let b = 0; b < setup.codebooks.length; b++) {
        const book = setup.codebooks[b];
        const plan = plans[b];
        if (plan.encoding === 'original') {
            w.copyBits(original, book.startBit, book.lookupEndBit);
            continue;
        }
        w.writeBits(codebookSync, 24);
        w.writeBits(book.dimensions, 16);
        w.writeBits(book.entries, 24);
        const lengths = plan.lengths;
        if (plan.encoding === 'ordered') {
            w.writeFlag(true);
            w.writeBits(lengths[0] - 1, 5);
            let current = 0;
            let length = lengths[0];
            while (current < book.entries) {
                let count = 0;
                while (current + count < book.entries && lengths[current + count] === length) {
                    count++;
                }
                w.writeBits(count, ilog(book.entries - current));
                current += count;
                length++;
            }
        } else {
            w.writeFlag(false);
            const sparse = plan.encoding === 'sparse';
            w.writeFlag(sparse);
            for (let e = 0; e < book.entries; e++) {
                if (sparse) {
                    w.writeFlag(lengths[e] > 0);
                    if (lengths[e] === 0) {
                        continue;
                    }
                }
                w.writeBits(lengths[e] - 1, 5);
            }
        }
        w.copyBits(original, book.lookupStartBit, book.lookupEndBit);
    }
    w.copyBits(original, setup.afterCodebooksBit, setup.endBit);
    return w.toBytes();
}

/** A comment header with an empty vendor string and no comments (spec §5.2.1). */
function minimalComment(): Uint8Array {
    const w = new PacketBitWriter();
    w.writeBits(3, 8);
    for (const m of headerMagic) {
        w.writeBits(m, 8);
    }
    w.writeBits(0, 32);
    w.writeBits(0, 32);
    w.writeFlag(true);
    return w.toBytes();
}
