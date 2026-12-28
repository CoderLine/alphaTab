import { ilog, PacketBitReader } from './VorbisBits';

/**
 * Thrown when a stream is valid Vorbis but uses a feature the repacker leaves untouched
 * (for example floor type 0).
 */
export class UnsupportedVorbisError extends Error {}

/** Identification header fields (Vorbis I spec §4.2.2). */
export interface VorbisIdentification {
    channels: number;
    sampleRate: number;
    blocksize0: number;
    blocksize1: number;
}

/** A codebook as declared in the setup header (spec §3.2.1). */
export interface SetupCodebook {
    /** Bit offset of the codebook's sync pattern inside the setup packet. */
    startBit: number;
    dimensions: number;
    entries: number;
    /** Codeword length per entry; 0 marks an unused entry. */
    lengths: Uint8Array;
    lookupType: number;
    /** Bit range of the VQ lookup section (lookup type field included) inside the setup packet. */
    lookupStartBit: number;
    lookupEndBit: number;
}

/** Floor type 1 configuration (spec §7.2.2). */
export interface SetupFloor1 {
    partitionClassList: number[];
    classDimensions: number[];
    classSubclasses: number[];
    classMasterbooks: number[];
    /** Per class, `2^subclasses` book numbers; -1 marks "no book". */
    subclassBooks: number[][];
    multiplier: number;
}

/** Residue configuration (spec §8.6.1). */
export interface SetupResidue {
    type: number;
    begin: number;
    end: number;
    partitionSize: number;
    classifications: number;
    classbook: number;
    /** Per classification, eight pass book numbers; -1 marks an unused pass. */
    books: number[][];
}

/** Mapping type 0 configuration (spec §4.2.4). */
export interface SetupMapping {
    magnitude: number[];
    angle: number[];
    mux: number[];
    submapFloor: number[];
    submapResidue: number[];
}

/** Mode configuration (spec §4.2.4). */
export interface SetupMode {
    blockFlag: boolean;
    mapping: number;
}

/** The parsed setup header (spec §4.2.4). */
export interface VorbisSetupHeader {
    codebooks: SetupCodebook[];
    /** Bit offset in the setup packet where the time-domain transform section starts. */
    afterCodebooksBit: number;
    /** Bit length of the setup packet up to and including the framing bit. */
    endBit: number;
    floors: SetupFloor1[];
    residues: SetupResidue[];
    mappings: SetupMapping[];
    modes: SetupMode[];
}

function readCommonHeader(reader: PacketBitReader, expectedType: number): void {
    if (reader.readBits(8) !== expectedType) {
        throw new Error(`Vorbis: expected header type ${expectedType}`);
    }
    const magic = [0x76, 0x6f, 0x72, 0x62, 0x69, 0x73];
    for (const m of magic) {
        if (reader.readBits(8) !== m) {
            throw new Error('Vorbis: bad header magic');
        }
    }
}

/** Parses the identification header (spec §4.2.2). */
export function parseIdentification(packet: Uint8Array): VorbisIdentification {
    const r = new PacketBitReader(packet);
    readCommonHeader(r, 1);
    if (r.readBits(32) !== 0) {
        throw new Error('Vorbis: unsupported version');
    }
    const channels = r.readBits(8);
    const sampleRate = r.readBits(32);
    r.readBits(32);
    r.readBits(32);
    r.readBits(32);
    const blocksize0 = 1 << r.readBits(4);
    const blocksize1 = 1 << r.readBits(4);
    if (!r.readFlag()) {
        throw new Error('Vorbis: identification framing bit not set');
    }
    if (channels === 0 || sampleRate === 0 || blocksize0 < 64 || blocksize1 > 8192 || blocksize0 > blocksize1) {
        throw new Error('Vorbis: invalid identification header');
    }
    return { channels, sampleRate, blocksize0, blocksize1 };
}

/** Validates the comment header structure (spec §5.2.1) without keeping its content. */
export function validateComment(packet: Uint8Array): void {
    const r = new PacketBitReader(packet);
    readCommonHeader(r, 3);
    const vendorLength = r.readBits(32);
    if (vendorLength > packet.length) {
        throw new Error('Vorbis: bad vendor length');
    }
    for (let i = 0; i < vendorLength; i++) {
        r.readBits(8);
    }
    const count = r.readBits(32);
    for (let c = 0; c < count; c++) {
        const len = r.readBits(32);
        if (len > packet.length) {
            throw new Error('Vorbis: bad comment length');
        }
        for (let i = 0; i < len; i++) {
            r.readBits(8);
        }
    }
    if (!r.readFlag()) {
        throw new Error('Vorbis: comment framing bit not set');
    }
}

/** Number of VQ lookup values for lookup type 1 (spec §9.2.3). */
export function lookup1Values(entries: number, dimensions: number): number {
    let r = Math.floor(Math.pow(entries, 1 / dimensions));
    while (Math.pow(r + 1, dimensions) <= entries) {
        r++;
    }
    while (r > 0 && Math.pow(r, dimensions) > entries) {
        r--;
    }
    return r;
}

function parseCodebook(r: PacketBitReader): SetupCodebook {
    const startBit = r.bitPosition;
    if (r.readBits(24) !== 0x564342) {
        throw new Error('Vorbis: bad codebook sync');
    }
    const dimensions = r.readBits(16);
    const entries = r.readBits(24);
    if (dimensions === 0 || entries === 0) {
        throw new UnsupportedVorbisError('Vorbis: empty codebook');
    }
    const lengths = new Uint8Array(entries);
    if (r.readFlag()) {
        let current = 0;
        let length = r.readBits(5) + 1;
        while (current < entries) {
            const count = r.readBits(ilog(entries - current));
            if (length > 32 || current + count > entries) {
                throw new Error('Vorbis: bad ordered codebook');
            }
            lengths.fill(length, current, current + count);
            current += count;
            length++;
        }
    } else {
        const sparse = r.readFlag();
        for (let i = 0; i < entries; i++) {
            if (!sparse || r.readFlag()) {
                lengths[i] = r.readBits(5) + 1;
            }
        }
    }
    const lookupStartBit = r.bitPosition;
    const lookupType = r.readBits(4);
    if (lookupType === 1 || lookupType === 2) {
        r.readBits(32);
        r.readBits(32);
        const valueBits = r.readBits(4) + 1;
        r.readBits(1);
        const count = lookupType === 1 ? lookup1Values(entries, dimensions) : entries * dimensions;
        for (let i = 0; i < count; i++) {
            r.readBits(valueBits);
        }
    } else if (lookupType !== 0) {
        throw new Error('Vorbis: bad lookup type');
    }
    return { startBit, dimensions, entries, lengths, lookupType, lookupStartBit, lookupEndBit: r.bitPosition };
}

function checkBook(book: number, codebookCount: number): number {
    if (book >= codebookCount) {
        throw new Error('Vorbis: codebook index out of range');
    }
    return book;
}

/** Parses the setup header (spec §4.2.4); throws {@link UnsupportedVorbisError} for floor type 0. */
export function parseSetup(packet: Uint8Array, id: VorbisIdentification): VorbisSetupHeader {
    const r = new PacketBitReader(packet);
    readCommonHeader(r, 5);
    const codebookCount = r.readBits(8) + 1;
    const codebooks: SetupCodebook[] = [];
    for (let i = 0; i < codebookCount; i++) {
        codebooks.push(parseCodebook(r));
    }
    const afterCodebooksBit = r.bitPosition;

    const timeCount = r.readBits(6) + 1;
    for (let i = 0; i < timeCount; i++) {
        if (r.readBits(16) !== 0) {
            throw new Error('Vorbis: bad time domain transform');
        }
    }

    const floorCount = r.readBits(6) + 1;
    const floors: SetupFloor1[] = [];
    for (let i = 0; i < floorCount; i++) {
        const type = r.readBits(16);
        if (type === 0) {
            throw new UnsupportedVorbisError('Vorbis: floor type 0');
        }
        if (type !== 1) {
            throw new Error('Vorbis: bad floor type');
        }
        const partitions = r.readBits(5);
        const partitionClassList: number[] = [];
        let maxClass = -1;
        for (let p = 0; p < partitions; p++) {
            const c = r.readBits(4);
            partitionClassList.push(c);
            maxClass = Math.max(maxClass, c);
        }
        const classDimensions: number[] = [];
        const classSubclasses: number[] = [];
        const classMasterbooks: number[] = [];
        const subclassBooks: number[][] = [];
        for (let c = 0; c <= maxClass; c++) {
            classDimensions.push(r.readBits(3) + 1);
            const sub = r.readBits(2);
            classSubclasses.push(sub);
            classMasterbooks.push(sub > 0 ? checkBook(r.readBits(8), codebookCount) : -1);
            const books: number[] = [];
            for (let s = 0; s < 1 << sub; s++) {
                books.push(checkBook(r.readBits(8), codebookCount + 1) - 1);
            }
            subclassBooks.push(books);
        }
        const multiplier = r.readBits(2) + 1;
        const rangeBits = r.readBits(4);
        let values = 2;
        for (let p = 0; p < partitions; p++) {
            for (let d = 0; d < classDimensions[partitionClassList[p]]; d++) {
                r.readBits(rangeBits);
                values++;
            }
        }
        if (values > 65) {
            throw new Error('Vorbis: too many floor1 values');
        }
        floors.push({
            partitionClassList,
            classDimensions,
            classSubclasses,
            classMasterbooks,
            subclassBooks,
            multiplier
        });
    }

    const residueCount = r.readBits(6) + 1;
    const residues: SetupResidue[] = [];
    for (let i = 0; i < residueCount; i++) {
        const type = r.readBits(16);
        if (type > 2) {
            throw new Error('Vorbis: bad residue type');
        }
        const begin = r.readBits(24);
        const end = r.readBits(24);
        const partitionSize = r.readBits(24) + 1;
        const classifications = r.readBits(6) + 1;
        const classbook = checkBook(r.readBits(8), codebookCount);
        const cascade: number[] = [];
        for (let c = 0; c < classifications; c++) {
            const low = r.readBits(3);
            const high = r.readFlag() ? r.readBits(5) : 0;
            cascade.push(high * 8 + low);
        }
        const books: number[][] = [];
        for (let c = 0; c < classifications; c++) {
            const passBooks: number[] = [];
            for (let pass = 0; pass < 8; pass++) {
                if ((cascade[c] & (1 << pass)) !== 0) {
                    const book = checkBook(r.readBits(8), codebookCount);
                    if (codebooks[book].lookupType === 0) {
                        throw new UnsupportedVorbisError('Vorbis: residue book without VQ lookup');
                    }
                    passBooks.push(book);
                } else {
                    passBooks.push(-1);
                }
            }
            books.push(passBooks);
        }
        residues.push({ type, begin, end, partitionSize, classifications, classbook, books });
    }

    const mappingCount = r.readBits(6) + 1;
    const mappings: SetupMapping[] = [];
    for (let i = 0; i < mappingCount; i++) {
        if (r.readBits(16) !== 0) {
            throw new Error('Vorbis: bad mapping type');
        }
        const submaps = r.readFlag() ? r.readBits(4) + 1 : 1;
        const magnitude: number[] = [];
        const angle: number[] = [];
        if (r.readFlag()) {
            const steps = r.readBits(8) + 1;
            const bits = ilog(id.channels - 1);
            for (let s = 0; s < steps; s++) {
                const m = r.readBits(bits);
                const a = r.readBits(bits);
                if (m === a || m >= id.channels || a >= id.channels) {
                    throw new Error('Vorbis: bad channel coupling');
                }
                magnitude.push(m);
                angle.push(a);
            }
        }
        if (r.readBits(2) !== 0) {
            throw new Error('Vorbis: mapping reserved bits set');
        }
        const mux: number[] = [];
        for (let c = 0; c < id.channels; c++) {
            if (submaps > 1) {
                const m = r.readBits(4);
                if (m >= submaps) {
                    throw new Error('Vorbis: bad mapping mux');
                }
                mux.push(m);
            } else {
                mux.push(0);
            }
        }
        const submapFloor: number[] = [];
        const submapResidue: number[] = [];
        for (let s = 0; s < submaps; s++) {
            r.readBits(8);
            const floor = r.readBits(8);
            const residue = r.readBits(8);
            if (floor >= floorCount || residue >= residueCount) {
                throw new Error('Vorbis: bad submap');
            }
            submapFloor.push(floor);
            submapResidue.push(residue);
        }
        mappings.push({ magnitude, angle, mux, submapFloor, submapResidue });
    }

    const modeCount = r.readBits(6) + 1;
    const modes: SetupMode[] = [];
    for (let i = 0; i < modeCount; i++) {
        const blockFlag = r.readFlag();
        if (r.readBits(16) !== 0 || r.readBits(16) !== 0) {
            throw new Error('Vorbis: bad mode window/transform type');
        }
        const mapping = r.readBits(8);
        if (mapping >= mappingCount) {
            throw new Error('Vorbis: bad mode mapping');
        }
        modes.push({ blockFlag, mapping });
    }
    if (!r.readFlag()) {
        throw new Error('Vorbis: setup framing bit not set');
    }
    return { codebooks, afterCodebooksBit, endBit: r.bitPosition, floors, residues, mappings, modes };
}
