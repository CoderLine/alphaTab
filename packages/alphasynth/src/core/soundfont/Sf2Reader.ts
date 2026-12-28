import {
    RawBag,
    RawGenerator,
    RawInstrumentHeader,
    RawModulator,
    RawPresetHeader,
    RawSampleHeader,
    RawSf2Data
} from '@coderline/alphasynth/core/soundfont/Sf2Structs';

/**
 * Synchronous RIFF/SF2 parser that converts a raw `ArrayBuffer` into a
 * `RawSf2Data` hydra containing all nine SF2 sub-chunk arrays.
 *
 * Parsing is done entirely with `DataView` to avoid typed-array alignment
 * constraints and to keep the code synchronous. The parser walks the RIFF
 * chunk tree recursively, dispatching known four-character codes to their
 * respective record parsers and silently skipping unknown chunks.
 *
 * SF3 detection: any sample header with the compressed flag (`sfSampleType`
 * bit 4); a version 3 file without per-sample flags whose pool starts with
 * `OggS` counts as fully compressed. `RawSf2Data.isSf3` is set and the
 * `smpl` bytes are exposed as `smplRaw`; a higher layer decodes the OGG
 * streams before playback.
 *
 * Structurally unsound files (SF2 §3.3) are rejected with a descriptive `Error`.
 *
 * @internal
 */
export class Sf2Reader {
    /**
     * Parses an SF2 or SF3 file from an `ArrayBuffer` and returns the raw hydra.
     *
     * Validates the outer `RIFF/sfbk` container, then walks all nested LIST
     * chunks to populate the returned `RawSf2Data`. Throws if the buffer is
     * not a valid RIFF file or does not carry the `sfbk` form type.
     *
     * @param buffer Raw bytes of the `.sf2` or `.sf3` file.
     * @returns Fully populated `RawSf2Data` ready for `Sf2RegionResolver`.
     * @throws Error if the buffer is not a valid RIFF/sfbk file.
     */
    static parse(buffer: ArrayBuffer): RawSf2Data {
        const view = new DataView(buffer);
        const data = new RawSf2Data();

        // Expect RIFF header
        const riffId = Sf2Reader._readFourCC(view, 0);
        if (riffId !== 'RIFF') {
            throw new Error('Not a RIFF file');
        }
        const riffSize = view.getUint32(4, true);
        const formType = Sf2Reader._readFourCC(view, 8);
        if (formType !== 'sfbk') {
            throw new Error('Not an SF2 file');
        }

        // Parse the LIST chunks inside the RIFF
        Sf2Reader._parseChunks(view, buffer, data, 12, Math.min(8 + riffSize, buffer.byteLength));

        Sf2Reader._derive(data);
        return data;
    }

    private static readonly _hydraChunks: Array<string> = [
        'phdr',
        'pbag',
        'pmod',
        'pgen',
        'inst',
        'ibag',
        'imod',
        'igen',
        'shdr'
    ];

    /** Record size in bytes of a hydra chunk (SF2 §7.2-§7.10), or 0 for any other chunk. */
    private static _recordSize(id: string): number {
        switch (id) {
            case 'phdr':
                return 38;
            case 'pbag':
            case 'ibag':
            case 'pgen':
            case 'igen':
                return 4;
            case 'pmod':
            case 'imod':
                return 10;
            case 'inst':
                return 22;
            case 'shdr':
                return 46;
            default:
                return 0;
        }
    }

    /** Chunks the parser consumes; a declared size beyond the buffer for one of these means truncation. */
    private static readonly _knownChunks: Set<string> = new Set<string>([
        'ifil',
        'INAM',
        'smpl',
        'sm24',
        'phdr',
        'pbag',
        'pmod',
        'pgen',
        'inst',
        'ibag',
        'imod',
        'igen',
        'shdr'
    ]);

    /**
     * Rejects structurally unsound files (SF2 §3.3, §5.1, §7.2-§7.10): missing mandatory chunks, bad
     * record counts, non-monotonic or out-of-range indices. `pmod`/`imod` may be absent.
     *
     * @throws Error describing the first violation found.
     */
    static validate(data: RawSf2Data): void {
        if (!data.chunkIds.has('ifil')) {
            throw new Error('SF2: bad ifil');
        }
        for (let i = 0; i < Sf2Reader._hydraChunks.length; i++) {
            const id = Sf2Reader._hydraChunks[i];
            if (!data.chunkIds.has(id) && id !== 'pmod' && id !== 'imod') {
                throw new Error(`SF2: missing ${id}`);
            }
        }
        Sf2Reader._validateIndices(data);
    }

    /** Derives SF3 and 24-bit state from the parsed chunks. */
    private static _derive(data: RawSf2Data): void {
        let compressed = false;
        for (let i = 0; i < data.sampleHeaders.length; i++) {
            if ((data.sampleHeaders[i].sampleType & 0x10) !== 0) {
                compressed = true;
                break;
            }
        }
        // Early SF3 writers left the per-sample flag unset; an Ogg stream at the start of a version 3 pool
        // then marks every sample as compressed.
        if (!compressed && data.versionMajor >= 3 && Sf2Reader._startsWithOgg(data.smplRaw)) {
            for (let i = 0; i < data.sampleHeaders.length - 1; i++) {
                data.sampleHeaders[i].sampleType |= 0x10;
            }
            compressed = data.sampleHeaders.length > 1;
        }
        data.isSf3 = compressed;
        if (!data.isSf3) {
            data.smplRaw = new Uint8Array(0);
        }

        // SF2 §6.2: sm24 applies from ifil 2.04 on and only when it covers every smpl point.
        const versionOk = data.versionMajor > 2 || (data.versionMajor === 2 && data.versionMinor >= 4);
        if (data.sm24Data !== null && (data.isSf3 || !versionOk || data.sm24Data.length < data.smplData.length)) {
            data.sm24Data = null;
        }
    }

    private static _startsWithOgg(bytes: Uint8Array): boolean {
        return bytes.length >= 4 && bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
    }

    private static _validateIndices(data: RawSf2Data): void {
        if (data.presetHeaders.length < 2) {
            throw new Error('SF2: bad record count');
        }
        if (data.instHeaders.length < 2) {
            throw new Error('SF2: bad record count');
        }
        if (data.sampleHeaders.length < 1 || data.presetBags.length < 1 || data.instBags.length < 1) {
            throw new Error('SF2: bad record count');
        }
        let previous = 0;
        for (let i = 0; i < data.presetHeaders.length; i++) {
            const index = data.presetHeaders[i].bagIndex;
            if (index < previous || index >= data.presetBags.length) {
                throw new Error('SF2: bad bag indices');
            }
            previous = index;
        }
        previous = 0;
        for (let i = 0; i < data.instHeaders.length; i++) {
            const index = data.instHeaders[i].bagIndex;
            if (index < previous || index >= data.instBags.length) {
                throw new Error('SF2: bad bag indices');
            }
            previous = index;
        }
        Sf2Reader._validateBags(data.presetBags, data.presetGens.length, data.presetMods.length);
        Sf2Reader._validateBags(data.instBags, data.instGens.length, data.instMods.length);
        for (let i = 0; i < data.instGens.length; i++) {
            if (data.instGens[i].oper === 53 && data.instGens[i].amount >= data.sampleHeaders.length - 1) {
                throw new Error('SF2: bad sampleID');
            }
        }
    }

    private static _validateBags(bags: Array<RawBag>, genCount: number, modCount: number): void {
        let prevGen = 0;
        let prevMod = 0;
        for (let i = 0; i < bags.length; i++) {
            const bag = bags[i];
            if (
                bag.genIndex < prevGen ||
                bag.modIndex < prevMod ||
                bag.genIndex > genCount ||
                bag.modIndex > modCount
            ) {
                throw new Error('SF2: bad bag indices');
            }
            prevGen = bag.genIndex;
            prevMod = bag.modIndex;
        }
    }

    /**
     * Recursively walks RIFF chunks in the byte range [`start`, `end`).
     * LIST chunks are descended into; all other chunks are dispatched to
     * `_dispatchChunk`. The RIFF pad byte (added when chunk size is odd) is
     * consumed so that alignment is always maintained.
     */
    private static _parseChunks(
        view: DataView,
        buffer: ArrayBuffer,
        data: RawSf2Data,
        start: number,
        end: number
    ): void {
        let offset = start;
        while (offset < end - 8) {
            const id = Sf2Reader._readFourCC(view, offset);
            const size = view.getUint32(offset + 4, true);
            const dataOffset = offset + 8;

            if (id === 'LIST') {
                const formType = Sf2Reader._readFourCC(view, dataOffset);
                Sf2Reader._parseChunks(view, buffer, data, dataOffset + 4, dataOffset + size);
                // suppress unused warning
                void formType;
            } else {
                Sf2Reader._dispatchChunk(view, buffer, data, id, dataOffset, size);
            }

            offset += 8 + size + (size & 1);
        }
    }

    /**
     * Routes a leaf RIFF chunk to its specific parser by four-character code.
     * Unknown chunk IDs are silently skipped.
     */
    private static _dispatchChunk(
        view: DataView,
        buffer: ArrayBuffer,
        data: RawSf2Data,
        id: string,
        dataOffset: number,
        size: number
    ): void {
        if (Sf2Reader._knownChunks.has(id)) {
            if (dataOffset + size > view.byteLength) {
                throw new Error(`SF2: ${id} exceeds file`);
            }
            data.chunkIds.add(id);
        }
        const recordSize = Sf2Reader._recordSize(id);
        if (recordSize > 0 && size % recordSize !== 0) {
            throw new Error(`SF2: bad ${id} size`);
        }
        switch (id) {
            case 'ifil':
                if (size === 4) {
                    data.versionMajor = view.getUint16(dataOffset, true);
                    data.versionMinor = view.getUint16(dataOffset + 2, true);
                } else {
                    data.chunkIds.delete('ifil');
                }
                break;
            case 'INAM':
                data.name = Sf2Reader._readString(view, dataOffset, size);
                break;
            case 'smpl':
                Sf2Reader._parseSmpl(buffer, data, dataOffset, size);
                break;
            case 'sm24':
                data.sm24Data = new Uint8Array(buffer, dataOffset, size);
                break;
            case 'phdr':
                data.presetHeaders = Sf2Reader._parsePhdr(view, dataOffset, size);
                break;
            case 'pbag':
                data.presetBags = Sf2Reader._parseBags(view, dataOffset, size);
                break;
            case 'pmod':
                data.presetMods = Sf2Reader._parseMods(view, dataOffset, size);
                break;
            case 'pgen':
                data.presetGens = Sf2Reader._parseGens(view, dataOffset, size);
                break;
            case 'inst':
                data.instHeaders = Sf2Reader._parseInst(view, dataOffset, size);
                break;
            case 'ibag':
                data.instBags = Sf2Reader._parseBags(view, dataOffset, size);
                break;
            case 'imod':
                data.instMods = Sf2Reader._parseMods(view, dataOffset, size);
                break;
            case 'igen':
                data.instGens = Sf2Reader._parseGens(view, dataOffset, size);
                break;
            case 'shdr':
                data.sampleHeaders = Sf2Reader._parseShdr(view, dataOffset, size);
                break;
            default:
                // silently skip unknown chunks
                break;
        }
    }

    private static _readFourCC(view: DataView, offset: number): string {
        return String.fromCharCode(
            view.getUint8(offset),
            view.getUint8(offset + 1),
            view.getUint8(offset + 2),
            view.getUint8(offset + 3)
        );
    }

    private static _readString(view: DataView, offset: number, length: number): string {
        const bytes: Array<number> = [];
        for (let i = 0; i < length; i++) {
            const ch = view.getUint8(offset + i);
            if (ch === 0) {
                break;
            }
            bytes.push(ch);
        }
        let result = '';
        for (let i = 0; i < bytes.length; i++) {
            result += String.fromCharCode(bytes[i]);
        }
        return result;
    }

    /**
     * Parses the `smpl` chunk: exposes the bytes as 16-bit points (`smplData`, no copy) and as
     * raw bytes for SF3 (`smplRaw`, cleared by `_finish` for SF2).
     */
    private static _parseSmpl(buffer: ArrayBuffer, data: RawSf2Data, offset: number, size: number): void {
        if (size < 4) {
            return;
        }
        data.smplRaw = new Uint8Array(buffer, offset, size);
        if ((offset & 1) === 0) {
            data.smplData = new Int16Array(buffer, offset, size >> 1);
        } else {
            data.smplData = new Int16Array(buffer.slice(offset, offset + (size & ~1)));
        }
    }

    /** Parses `phdr` records; each record is 38 bytes (SF2 §7.2). */
    private static _parsePhdr(view: DataView, offset: number, size: number): Array<RawPresetHeader> {
        const count = (size / 38) | 0;
        const records: Array<RawPresetHeader> = [];
        for (let i = 0; i < count; i++) {
            const base = offset + i * 38;
            const rec = new RawPresetHeader();
            rec.name = Sf2Reader._readString(view, base, 20);
            rec.preset = view.getUint16(base + 20, true);
            rec.bank = view.getUint16(base + 22, true);
            rec.bagIndex = view.getUint16(base + 24, true);
            // library(uint32) at base+26, genre(uint32) at base+30, morphology(uint32) at base+34 - skip
            records.push(rec);
        }
        return records;
    }

    /** Parses `pbag` or `ibag` records; each record is 4 bytes (SF2 §7.3/§7.7). */
    private static _parseBags(view: DataView, offset: number, size: number): Array<RawBag> {
        const count = (size / 4) | 0;
        const records: Array<RawBag> = [];
        for (let i = 0; i < count; i++) {
            const base = offset + i * 4;
            const rec = new RawBag();
            rec.genIndex = view.getUint16(base, true);
            rec.modIndex = view.getUint16(base + 2, true);
            records.push(rec);
        }
        return records;
    }

    /** Parses `pmod` or `imod` records; each record is 10 bytes (SF2 §8.2). */
    private static _parseMods(view: DataView, offset: number, size: number): Array<RawModulator> {
        const count = (size / 10) | 0;
        const records: Array<RawModulator> = [];
        for (let i = 0; i < count; i++) {
            const base = offset + i * 10;
            const rec = new RawModulator();
            rec.srcOper = view.getUint16(base, true);
            rec.destOper = view.getUint16(base + 2, true);
            rec.amount = view.getInt16(base + 4, true);
            rec.amtSrcOper = view.getUint16(base + 6, true);
            rec.transOper = view.getUint16(base + 8, true);
            records.push(rec);
        }
        return records;
    }

    /**
     * Parses `pgen` or `igen` records; each record is 4 bytes (SF2 §8.1).
     *
     * `KeyRange` (oper 43) and `VelRange` (oper 44) store their amount as two
     * unsigned bytes rather than a signed 16-bit integer; both the packed word
     * and the individual bytes are stored for downstream convenience.
     */
    private static _parseGens(view: DataView, offset: number, size: number): Array<RawGenerator> {
        const count = (size / 4) | 0;
        const records: Array<RawGenerator> = [];
        for (let i = 0; i < count; i++) {
            const base = offset + i * 4;
            const rec = new RawGenerator();
            rec.oper = view.getUint16(base, true);
            if (rec.oper === 43 || rec.oper === 44) {
                // KeyRange or VelRange: lo byte, hi byte
                rec.amountLo = view.getUint8(base + 2);
                rec.amountHi = view.getUint8(base + 3);
                rec.amount = (rec.amountHi << 8) | rec.amountLo;
            } else if (rec.oper === 41 || rec.oper === 53) {
                // Instrument (41) and SampleID (53) are unsigned 16-bit indices (SF2 §8.1.2)
                rec.amount = view.getUint16(base + 2, true);
                rec.amountLo = 0;
                rec.amountHi = 0;
            } else {
                rec.amount = view.getInt16(base + 2, true);
                rec.amountLo = 0;
                rec.amountHi = 0;
            }
            records.push(rec);
        }
        return records;
    }

    /** Parses `inst` records; each record is 22 bytes (SF2 §7.6). */
    private static _parseInst(view: DataView, offset: number, size: number): Array<RawInstrumentHeader> {
        const count = (size / 22) | 0;
        const records: Array<RawInstrumentHeader> = [];
        for (let i = 0; i < count; i++) {
            const base = offset + i * 22;
            const rec = new RawInstrumentHeader();
            rec.name = Sf2Reader._readString(view, base, 20);
            rec.bagIndex = view.getUint16(base + 20, true);
            records.push(rec);
        }
        return records;
    }

    /** Parses `shdr` records; each record is 46 bytes (SF2 §7.10). */
    private static _parseShdr(view: DataView, offset: number, size: number): Array<RawSampleHeader> {
        const count = (size / 46) | 0;
        const records: Array<RawSampleHeader> = [];
        for (let i = 0; i < count; i++) {
            const base = offset + i * 46;
            const rec = new RawSampleHeader();
            rec.name = Sf2Reader._readString(view, base, 20);
            rec.start = view.getUint32(base + 20, true);
            rec.end = view.getUint32(base + 24, true);
            rec.startLoop = view.getUint32(base + 28, true);
            rec.endLoop = view.getUint32(base + 32, true);
            rec.sampleRate = view.getUint32(base + 36, true);
            rec.originalPitch = view.getUint8(base + 40);
            rec.pitchCorrection = view.getInt8(base + 41);
            rec.sampleLink = view.getUint16(base + 42, true);
            rec.sampleType = view.getUint16(base + 44, true);
            records.push(rec);
        }
        return records;
    }
}
