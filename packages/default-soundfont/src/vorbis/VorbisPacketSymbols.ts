import { ilog, type PacketBitReader } from './VorbisBits';
import type { VorbisIdentification, VorbisSetupHeader } from './VorbisHeaders';
import type { CodewordDecoder } from './VorbisHuffman';

/** Thrown when an audio packet is decodable but takes a path whose decoder behaviour differs between implementations. */
export class AmbiguousPacketError extends Error {}

/**
 * The entropy-coded content of one audio packet in read order: pairs of `(tag, value)` where a tag
 * `>= 0` is a codebook number with `value` the entry read from it, and a tag `< 0` is `-n` for `n`
 * raw bits with `value` their unsigned integer value.
 */
export class PacketSymbols {
    data: Int32Array = new Int32Array(64);
    length: number = 0;

    push(tag: number, value: number): void {
        if (this.length + 2 > this.data.length) {
            const grown = new Int32Array(this.data.length * 2);
            grown.set(this.data);
            this.data = grown;
        }
        this.data[this.length++] = tag;
        this.data[this.length++] = value;
    }

    equals(other: PacketSymbols): boolean {
        if (this.length !== other.length) {
            return false;
        }
        for (let i = 0; i < this.length; i++) {
            if (this.data[i] !== other.data[i]) {
                return false;
            }
        }
        return true;
    }
}

const floor1Ranges = [256, 128, 86, 64];

/**
 * Reads one audio packet down to codebook symbols as a Vorbis I decoder does (spec §4.3.1–4.3.4,
 * §7.2.3, §8.6.2), without synthesis. Returns the block size of the packet. Throws
 * `EndOfPacketError` if the packet ends before the decoder would stop reading, `InvalidCodewordError`
 * for a bit pattern outside a codebook, and {@link AmbiguousPacketError} for non-audio packets and
 * out-of-range values that decoders reject inconsistently.
 */
export function readPacketSymbols(
    reader: PacketBitReader,
    id: VorbisIdentification,
    setup: VorbisSetupHeader,
    decoders: CodewordDecoder[],
    out: PacketSymbols
): number {
    const raw = (n: number): number => {
        if (n === 0) {
            return 0;
        }
        const v = reader.readBits(n);
        out.push(-n, v);
        return v;
    };
    const symbol = (book: number): number => {
        const v = decoders[book].decode(reader);
        out.push(book, v);
        return v;
    };

    if (raw(1) !== 0) {
        throw new AmbiguousPacketError('Vorbis: non-audio packet in audio section');
    }
    const mode = raw(ilog(setup.modes.length - 1));
    if (mode >= setup.modes.length) {
        throw new AmbiguousPacketError('Vorbis: mode number out of range');
    }
    const modeInfo = setup.modes[mode];
    if (modeInfo.blockFlag) {
        raw(1);
        raw(1);
    }
    const blockSize = modeInfo.blockFlag ? id.blocksize1 : id.blocksize0;
    const mapping = setup.mappings[modeInfo.mapping];
    const channels = id.channels;

    const noResidue: boolean[] = [];
    for (let ch = 0; ch < channels; ch++) {
        const floor = setup.floors[mapping.submapFloor[mapping.mux[ch]]];
        const nonzero = raw(1) !== 0;
        noResidue.push(!nonzero);
        if (!nonzero) {
            continue;
        }
        const yBits = ilog(floor1Ranges[floor.multiplier - 1] - 1);
        raw(yBits);
        raw(yBits);
        for (const cls of floor.partitionClassList) {
            const cdim = floor.classDimensions[cls];
            const cbits = floor.classSubclasses[cls];
            const csub = (1 << cbits) - 1;
            let cval = cbits > 0 ? symbol(floor.classMasterbooks[cls]) : 0;
            for (let j = 0; j < cdim; j++) {
                const book = floor.subclassBooks[cls][cval & csub];
                cval = cval >>> cbits;
                if (book >= 0) {
                    symbol(book);
                }
            }
        }
    }

    // spec §4.3.3: a coupled pair is decoded if either channel's floor is in use
    for (let s = 0; s < mapping.magnitude.length; s++) {
        const m = mapping.magnitude[s];
        const a = mapping.angle[s];
        if (!noResidue[m] || !noResidue[a]) {
            noResidue[m] = false;
            noResidue[a] = false;
        }
    }

    for (let submap = 0; submap < mapping.submapResidue.length; submap++) {
        const doNotDecode: boolean[] = [];
        for (let ch = 0; ch < channels; ch++) {
            if (mapping.mux[ch] === submap) {
                doNotDecode.push(noResidue[ch]);
            }
        }
        readResidue(setup, setup.residues[mapping.submapResidue[submap]], blockSize / 2, doNotDecode, symbol);
    }
    return blockSize;
}

function readResidue(
    setup: VorbisSetupHeader,
    residue: VorbisSetupHeader['residues'][number],
    halfBlock: number,
    doNotDecode: boolean[],
    symbol: (book: number) => number
): void {
    let vectors = doNotDecode;
    let actualSize = halfBlock;
    if (residue.type === 2) {
        let any = false;
        for (const d of doNotDecode) {
            any = any || !d;
        }
        if (!any) {
            return;
        }
        vectors = [false];
        actualSize = halfBlock * doNotDecode.length;
    }
    const limitBegin = Math.min(residue.begin, actualSize);
    const limitEnd = Math.min(residue.end, actualSize);
    if (limitEnd <= limitBegin) {
        return;
    }
    const partitionsToRead = Math.floor((limitEnd - limitBegin) / residue.partitionSize);
    if (partitionsToRead === 0) {
        return;
    }
    const classbook = setup.codebooks[residue.classbook];
    const classwordsPerCodeword = classbook.dimensions;
    const classLimit = Math.pow(residue.classifications, classwordsPerCodeword);
    const classifications: Int32Array[] = vectors.map(() => new Int32Array(partitionsToRead + classwordsPerCodeword));
    for (let pass = 0; pass < 8; pass++) {
        let partition = 0;
        while (partition < partitionsToRead) {
            if (pass === 0) {
                for (let v = 0; v < vectors.length; v++) {
                    if (vectors[v]) {
                        continue;
                    }
                    let temp = symbol(residue.classbook);
                    // libvorbis stops decoding the residue on such values; the spec does not
                    if (temp >= classLimit) {
                        throw new AmbiguousPacketError('Vorbis: residue classification out of range');
                    }
                    for (let i = classwordsPerCodeword - 1; i >= 0; i--) {
                        classifications[v][i + partition] = temp % residue.classifications;
                        temp = Math.floor(temp / residue.classifications);
                    }
                }
            }
            for (let i = 0; i < classwordsPerCodeword && partition < partitionsToRead; i++) {
                for (let v = 0; v < vectors.length; v++) {
                    if (vectors[v]) {
                        continue;
                    }
                    const book = residue.books[classifications[v][partition]][pass];
                    if (book < 0) {
                        continue;
                    }
                    const dims = setup.codebooks[book].dimensions;
                    // format 0 reads floor(n / dim) vectors, formats 1 and 2 read until n values are filled
                    const reads =
                        residue.type === 0
                            ? Math.floor(residue.partitionSize / dims)
                            : Math.ceil(residue.partitionSize / dims);
                    for (let k = 0; k < reads; k++) {
                        symbol(book);
                    }
                }
                partition++;
            }
        }
    }
}
