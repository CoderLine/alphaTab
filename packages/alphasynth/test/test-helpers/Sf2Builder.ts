/**
 * Describes one sample added through `Sf2Builder.addSample`.
 *
 * Loop points are relative to the first data point of this sample; the builder
 * converts them to the absolute `shdr` indices required by SF2 §7.10. The
 * `header*` fields bypass that conversion and write the given absolute value
 * verbatim, which is how tests produce out-of-range or inverted sample headers.
 *
 * @record
 * @internal
 */
export interface Sf2SampleOptions {
    /** 16-bit signed PCM points (the upper 16 bits of each point when `sm24` is set). */
    data: Int16Array;
    /** Sample name, at most 20 ASCII characters (longer names are truncated). Default `"sample<n>"`. */
    name?: string;
    /** Least-significant byte of each data point for the `sm24` chunk (SF2 §6.2); length must equal `data.length`. */
    sm24?: Uint8Array | null;
    /** `dwSampleRate` in Hz. Default 44100. */
    sampleRate?: number;
    /** `byOriginalPitch` as a raw byte (0–255). Default 60. */
    originalPitch?: number;
    /** `chPitchCorrection` in cents, written as a signed byte. Default 0. */
    pitchCorrection?: number;
    /**
     * Loop start in data points relative to the sample start. Default `Sf2Builder.LoopGuard` (8), the
     * minimum number of valid points before `dwStartloop` required by SF2 §7.10.
     */
    loopStart?: number;
    /**
     * Loop end in data points relative to the sample start. Default `data.length - Sf2Builder.LoopGuard`
     * (8 valid points after `dwEndloop`, SF2 §7.10). Samples shorter than 48 points cannot satisfy §7.10
     * and get a degenerate or inverted default loop.
     */
    loopEnd?: number;
    /**
     * `sfSampleType` (1 mono, 2 right, 4 left, 8 linked, bit 15 ROM, bit 4 SF3 compressed). Default 1, or
     * 4/2 for the left/right sample of `Sf2Builder.addStereoPair`.
     */
    sampleType?: number;
    /** `wSampleLink`: `shdr` index of the stereo partner. Default 0, or the partner index within `addStereoPair`. */
    sampleLink?: number;
    /** Zero-valued points written after the sample (SF2 §6.1 requires at least 46). Default 46. */
    padding?: number;
    /** Absolute `dwStart` override. */
    headerStart?: number;
    /** Absolute `dwEnd` override. */
    headerEnd?: number;
    /** Absolute `dwStartloop` override. */
    headerLoopStart?: number;
    /** Absolute `dwEndloop` override. */
    headerLoopEnd?: number;
}

/**
 * One `sfGenList` record: generator operator plus its raw 16-bit amount word.
 * @internal
 */
export class Sf2BuilderGenerator {
    readonly oper: number;
    /** Amount as an unsigned 16-bit word (the bit pattern written to the file). */
    readonly amountWord: number;

    constructor(oper: number, amountWord: number) {
        this.oper = oper;
        this.amountWord = amountWord & 0xffff;
    }
}

/**
 * One `sfModList` record (SF2 §7.4/§7.8), stored exactly as written to the file.
 * @internal
 */
export class Sf2BuilderModulator {
    readonly srcOper: number;
    readonly destOper: number;
    /** Signed 16-bit `modAmount`. */
    readonly amount: number;
    readonly amtSrcOper: number;
    readonly transOper: number;

    constructor(srcOper: number, destOper: number, amount: number, amtSrcOper: number, transOper: number) {
        this.srcOper = srcOper;
        this.destOper = destOper;
        this.amount = amount;
        this.amtSrcOper = amtSrcOper;
        this.transOper = transOper;
    }
}

/**
 * Collects the generators and modulators of one preset or instrument zone.
 *
 * Serialisation order of the generator list is: `keyRange()`, then
 * `velRange()`, then every `gen`/`genWord`/`genRange` call in call order, then
 * the terminal `sampleId()`/`instrument()`. This yields spec-ordered zones
 * (SF2 §7.5/§7.9) by default. Passing operator 41, 43, 44 or 53 to `gen`/
 * `genRange` writes it in the middle of the list instead, which is how tests
 * build ordering violations and duplicates.
 * @internal
 */
export class Sf2ZoneBuilder {
    private _keyRange: Sf2BuilderGenerator | null = null;
    private _velRange: Sf2BuilderGenerator | null = null;
    private _terminal: Sf2BuilderGenerator | null = null;
    private readonly _gens: Array<Sf2BuilderGenerator> = [];
    private readonly _mods: Array<Sf2BuilderModulator> = [];

    /** Sets the zone's KeyRange generator (43), always written first. */
    keyRange(lo: number, hi: number): Sf2ZoneBuilder {
        this._keyRange = new Sf2BuilderGenerator(43, (lo & 0xff) | ((hi & 0xff) << 8));
        return this;
    }

    /** Sets the zone's VelRange generator (44), written directly after any KeyRange. */
    velRange(lo: number, hi: number): Sf2ZoneBuilder {
        this._velRange = new Sf2BuilderGenerator(44, (lo & 0xff) | ((hi & 0xff) << 8));
        return this;
    }

    /** Appends a generator with a signed 16-bit amount (SHORT `shAmount`). */
    gen(oper: number, amount: number): Sf2ZoneBuilder {
        this._gens.push(new Sf2BuilderGenerator(oper, amount));
        return this;
    }

    /** Appends a generator with an unsigned 16-bit amount (WORD `wAmount`). */
    genWord(oper: number, value: number): Sf2ZoneBuilder {
        this._gens.push(new Sf2BuilderGenerator(oper, value));
        return this;
    }

    /** Appends a generator whose amount is a `rangesType` lo/hi byte pair. */
    genRange(oper: number, lo: number, hi: number): Sf2ZoneBuilder {
        this._gens.push(new Sf2BuilderGenerator(oper, (lo & 0xff) | ((hi & 0xff) << 8)));
        return this;
    }

    /** Sets the terminal sampleID generator (53) of an instrument zone. */
    sampleId(sampleIndex: number): Sf2ZoneBuilder {
        this._terminal = new Sf2BuilderGenerator(53, sampleIndex);
        return this;
    }

    /** Sets the terminal Instrument generator (41) of a preset zone. */
    instrument(instrumentIndex: number): Sf2ZoneBuilder {
        this._terminal = new Sf2BuilderGenerator(41, instrumentIndex);
        return this;
    }

    /**
     * Appends a modulator record. `amtSrcOper` and `transOper` default to 0
     * (no controller, linear transform).
     */
    mod(
        srcOper: number,
        destOper: number,
        amount: number,
        amtSrcOper: number = 0,
        transOper: number = 0
    ): Sf2ZoneBuilder {
        this._mods.push(new Sf2BuilderModulator(srcOper, destOper, amount, amtSrcOper, transOper));
        return this;
    }

    /** The generator records in the order they are serialised. */
    generators(): Array<Sf2BuilderGenerator> {
        const result: Array<Sf2BuilderGenerator> = [];
        if (this._keyRange !== null) {
            result.push(this._keyRange);
        }
        if (this._velRange !== null) {
            result.push(this._velRange);
        }
        for (const g of this._gens) {
            result.push(g);
        }
        if (this._terminal !== null) {
            result.push(this._terminal);
        }
        return result;
    }

    /** The modulator records in the order they are serialised. */
    modulators(): Array<Sf2BuilderModulator> {
        return this._mods;
    }
}

/**
 * An instrument (`inst` record) and its zones. Obtained from `Sf2Builder.addInstrument`.
 * @internal
 */
export class Sf2InstrumentBuilder {
    readonly name: string;
    /** Index of this instrument in the `inst` chunk, i.e. the value for a preset zone's Instrument generator. */
    readonly index: number;
    private _global: Sf2ZoneBuilder | null = null;
    private readonly _zones: Array<Sf2ZoneBuilder> = [];

    constructor(name: string, index: number) {
        this.name = name;
        this.index = index;
    }

    /** Returns the instrument's global zone, creating it on first call; it is always serialised first. */
    globalZone(): Sf2ZoneBuilder {
        if (this._global === null) {
            this._global = new Sf2ZoneBuilder();
        }
        return this._global;
    }

    /** Appends a local zone; call `sampleId()` on it to make it a valid non-global zone. */
    addZone(): Sf2ZoneBuilder {
        const z = new Sf2ZoneBuilder();
        this._zones.push(z);
        return z;
    }

    /** All zones in serialisation order (global zone first when present). */
    zones(): Array<Sf2ZoneBuilder> {
        const result: Array<Sf2ZoneBuilder> = [];
        if (this._global !== null) {
            result.push(this._global);
        }
        for (const z of this._zones) {
            result.push(z);
        }
        return result;
    }
}

/**
 * A preset (`phdr` record) and its zones. Obtained from `Sf2Builder.addPreset`.
 * @internal
 */
export class Sf2PresetBuilder {
    readonly name: string;
    /** MIDI program (`wPreset`). */
    readonly program: number;
    /** MIDI bank (`wBank`; 128 = GM percussion). */
    readonly bank: number;
    private _global: Sf2ZoneBuilder | null = null;
    private readonly _zones: Array<Sf2ZoneBuilder> = [];

    constructor(name: string, program: number, bank: number) {
        this.name = name;
        this.program = program;
        this.bank = bank;
    }

    /** Returns the preset's global zone, creating it on first call; it is always serialised first. */
    globalZone(): Sf2ZoneBuilder {
        if (this._global === null) {
            this._global = new Sf2ZoneBuilder();
        }
        return this._global;
    }

    /** Appends a local zone; call `instrument()` on it to make it a valid non-global zone. */
    addZone(): Sf2ZoneBuilder {
        const z = new Sf2ZoneBuilder();
        this._zones.push(z);
        return z;
    }

    /** All zones in serialisation order (global zone first when present). */
    zones(): Array<Sf2ZoneBuilder> {
        const result: Array<Sf2ZoneBuilder> = [];
        if (this._global !== null) {
            result.push(this._global);
        }
        for (const z of this._zones) {
            result.push(z);
        }
        return result;
    }
}

/**
 * `shdr` indices of a linked stereo pair. Obtained from `Sf2Builder.addStereoPair`.
 * @internal
 */
export class Sf2StereoPair {
    readonly leftIndex: number;
    readonly rightIndex: number;

    constructor(leftIndex: number, rightIndex: number) {
        this.leftIndex = leftIndex;
        this.rightIndex = rightIndex;
    }
}

/**
 * The two instrument zones created by `Sf2Builder.addStereoPreset`.
 * @internal
 */
export class Sf2StereoZones {
    readonly left: Sf2ZoneBuilder;
    readonly right: Sf2ZoneBuilder;

    constructor(left: Sf2ZoneBuilder, right: Sf2ZoneBuilder) {
        this.left = left;
        this.right = right;
    }
}

/**
 * A sample after layout in the pool: resolved options plus its absolute `shdr` values.
 * @internal
 */
class Sf2BuilderSampleEntry {
    readonly options: Sf2SampleOptions;
    readonly name: string;
    /** `sfSampleType` used when `options.sampleType` is absent. */
    defaultType: number = 1;
    /** `wSampleLink` used when `options.sampleLink` is absent. */
    defaultLink: number = 0;
    start: number = 0;
    end: number = 0;
    loopStart: number = 0;
    loopEnd: number = 0;

    constructor(options: Sf2SampleOptions, name: string) {
        this.options = options;
        this.name = name;
    }
}

/**
 * An extra chunk written at the start or end of one of the three top-level LISTs.
 * @internal
 */
class Sf2BuilderExtraChunk {
    readonly listType: string;
    readonly id: string;
    readonly data: Uint8Array;
    readonly atStart: boolean;

    constructor(listType: string, id: string, data: Uint8Array, atStart: boolean) {
        this.listType = listType;
        this.id = id;
        this.data = data;
        this.atStart = atStart;
    }
}

/**
 * Growable little-endian byte buffer used for RIFF serialisation.
 * @internal
 */
class Sf2ByteWriter {
    private _buf: Uint8Array = new Uint8Array(1024);
    private _len: number = 0;

    private _ensure(extra: number): void {
        if (this._len + extra <= this._buf.length) {
            return;
        }
        let cap = this._buf.length * 2;
        while (cap < this._len + extra) {
            cap *= 2;
        }
        const next = new Uint8Array(cap);
        next.set(this._buf.subarray(0, this._len), 0);
        this._buf = next;
    }

    u8(v: number): void {
        this._ensure(1);
        this._buf[this._len++] = v & 0xff;
    }

    u16(v: number): void {
        this.u8(v);
        this.u8(v >>> 8);
    }

    u32(v: number): void {
        this.u16(v & 0xffff);
        this.u16((v >>> 16) & 0xffff);
    }

    bytes(b: Uint8Array): void {
        this._ensure(b.length);
        this._buf.set(b, this._len);
        this._len += b.length;
    }

    /** Writes exactly `length` bytes of ASCII `s`, truncated or zero-filled. */
    fixedString(s: string, length: number): void {
        for (let i = 0; i < length; i++) {
            this.u8(i < s.length ? s.charCodeAt(i) : 0);
        }
    }

    fourCC(id: string): void {
        this.fixedString(id, 4);
    }

    toUint8Array(): Uint8Array {
        return this._buf.slice(0, this._len);
    }
}

/**
 * Writes minimal, byte-exact SoundFont 2.04 files for tests.
 *
 * The builder serialises RIFF directly from the record layouts of SF2 §4.4 and
 * shares no code with `Sf2Reader`, so tests built on it are an independent check
 * of the parser. Output layout: `RIFF('sfbk' LIST('INFO' ifil isng INAM [extra])
 * LIST('sdta' smpl [sm24]) LIST('pdta' phdr pbag pmod pgen inst ibag imod igen
 * shdr))`, each hydra chunk ending with its terminal record (EOP/EOI/EOS names,
 * terminal bag/gen/mod records all zero apart from the closing indices).
 *
 * Defaults produce a structurally sound file: ifil 2.04, isng "EMU8000",
 * INAM "Sf2Builder", 46 zero padding points after every sample (SF2 §6.1),
 * loops leaving 8 valid points on either side (SF2 §7.10 p.28–29), chunks
 * padded to even length. Escape hatches for malformed-file tests: `omitChunk`,
 * `addExtraChunk`, `setPdtaOrder`, `setSmplOverride`, `setSm24ChunkSize`, the
 * `header*` sample overrides and out-of-order generators via
 * `Sf2ZoneBuilder.gen`. Truncated files are produced by slicing the output;
 * individual fields can be patched after locating a chunk with `findChunkData`.
 *
 * Typical use:
 * ```ts
 * const b = new Sf2Builder();
 * const s = b.addSample({ data: Sf2Builder.sine(1024, 64) }); // loop 8..1016
 * b.addSimplePreset('Sine', 0, 0, s).gen(54, 1); // sampleModes = loop
 * const bytes = b.toArrayBuffer();
 * ```
 * @internal
 */
export class Sf2Builder {
    /** Byte size of one `phdr` record (SF2 §7.2). */
    static readonly PhdrSize: number = 38;
    /** Byte size of one `pbag`/`ibag` record (SF2 §7.3/§7.7). */
    static readonly BagSize: number = 4;
    /** Byte size of one `pmod`/`imod` record (SF2 §7.4/§7.8). */
    static readonly ModSize: number = 10;
    /** Byte size of one `pgen`/`igen` record (SF2 §7.5/§7.9). */
    static readonly GenSize: number = 4;
    /** Byte size of one `inst` record (SF2 §7.6). */
    static readonly InstSize: number = 22;
    /** Byte size of one `shdr` record (SF2 §7.10). */
    static readonly ShdrSize: number = 46;
    /** Valid data points kept before the default loop start and after the default loop end (SF2 §7.10 p.28–29). */
    static readonly LoopGuard: number = 8;
    /** Default number of zero points written after each sample (SF2 §6.1 p.20, §7.10 p.28). */
    static readonly SamplePadding: number = 46;
    /** Default canonical pdta sub-chunk order (SF2 §4.2). */
    static readonly PdtaOrder: Array<string> = ['phdr', 'pbag', 'pmod', 'pgen', 'inst', 'ibag', 'imod', 'igen', 'shdr'];

    private _versionMajor: number = 2;
    private _versionMinor: number = 4;
    private _soundEngine: string = 'EMU8000';
    private _name: string = 'Sf2Builder';
    private readonly _infoStrings: Map<string, string> = new Map<string, string>();
    private _romVersionMajor: number = -1;
    private _romVersionMinor: number = 0;
    private readonly _samples: Array<Sf2BuilderSampleEntry> = [];
    private readonly _instruments: Array<Sf2InstrumentBuilder> = [];
    private readonly _presets: Array<Sf2PresetBuilder> = [];
    private readonly _omitted: Set<string> = new Set<string>();
    private readonly _extra: Array<Sf2BuilderExtraChunk> = [];
    private _pdtaOrder: Array<string> = Sf2Builder.PdtaOrder;
    private _smplOverride: Uint8Array | null = null;
    private _sm24SizeOverride: number = -1;

    /** Sets the `ifil` version (SF2 §5.1). Default 2.04. */
    setVersion(major: number, minor: number): Sf2Builder {
        this._versionMajor = major;
        this._versionMinor = minor;
        return this;
    }

    /** Sets the `isng` target sound engine string (SF2 §5.2). */
    setSoundEngine(engine: string): Sf2Builder {
        this._soundEngine = engine;
        return this;
    }

    /** Sets the `INAM` bank name (SF2 §5.3). */
    setName(name: string): Sf2Builder {
        this._name = name;
        return this;
    }

    /**
     * Adds an optional zero-terminated INFO string chunk such as `irom`, `ICRD`,
     * `IENG`, `IPRD`, `ICOP`, `ICMT` or `ISFT` (SF2 §5.4–§5.11). Unknown ids are
     * written as well.
     */
    setInfo(id: string, text: string): Sf2Builder {
        this._infoStrings.set(id, text);
        return this;
    }

    /** Adds the optional `iver` ROM version chunk (SF2 §5.5). */
    setRomVersion(major: number, minor: number): Sf2Builder {
        this._romVersionMajor = major;
        this._romVersionMinor = minor;
        return this;
    }

    /**
     * Adds a sample to the pool and its `shdr` record.
     * @returns The sample's `shdr` index, i.e. the value for an instrument zone's sampleID generator.
     */
    addSample(options: Sf2SampleOptions): number {
        const index = this._samples.length;
        this._samples.push(new Sf2BuilderSampleEntry(options, options.name ?? `sample${index}`));
        return index;
    }

    /**
     * Adds a left (`sfSampleType` 4) and right (2) sample whose `wSampleLink` fields point at each
     * other (SF2 §7.10 p.29). Explicit `sampleType`/`sampleLink` in either options object take precedence,
     * which is how tests build broken links.
     */
    addStereoPair(left: Sf2SampleOptions, right: Sf2SampleOptions): Sf2StereoPair {
        const leftIndex = this.addSample(left);
        const rightIndex = this.addSample(right);
        const l = this._samples[leftIndex];
        l.defaultType = 4;
        l.defaultLink = rightIndex;
        const r = this._samples[rightIndex];
        r.defaultType = 2;
        r.defaultLink = leftIndex;
        return new Sf2StereoPair(leftIndex, rightIndex);
    }

    /** Adds an instrument; its `index` is assigned in call order. */
    addInstrument(name: string): Sf2InstrumentBuilder {
        const inst = new Sf2InstrumentBuilder(name, this._instruments.length);
        this._instruments.push(inst);
        return inst;
    }

    /** Adds a preset (`phdr` record) for MIDI `program`/`bank`. */
    addPreset(name: string, program: number, bank: number): Sf2PresetBuilder {
        const preset = new Sf2PresetBuilder(name, program, bank);
        this._presets.push(preset);
        return preset;
    }

    /**
     * Adds a one-zone instrument playing `sampleIndex` plus a one-zone preset
     * referencing it, both covering the full key and velocity range.
     * @returns The instrument zone, ready for further `gen`/`mod` calls.
     */
    addSimplePreset(name: string, program: number, bank: number, sampleIndex: number): Sf2ZoneBuilder {
        const inst = this.addInstrument(name);
        const zone = inst.addZone().sampleId(sampleIndex);
        this.addPreset(name, program, bank).addZone().instrument(inst.index);
        return zone;
    }

    /**
     * Adds a two-zone instrument playing both samples of `pair` (left zone first, so the pair lives in one
     * instrument as SF2 §7.10 p.29 requires) plus a one-zone preset referencing it. No pan generators are
     * written; add them on the returned zones.
     */
    addStereoPreset(name: string, program: number, bank: number, pair: Sf2StereoPair): Sf2StereoZones {
        const inst = this.addInstrument(name);
        const left = inst.addZone().sampleId(pair.leftIndex);
        const right = inst.addZone().sampleId(pair.rightIndex);
        this.addPreset(name, program, bank).addZone().instrument(inst.index);
        return new Sf2StereoZones(left, right);
    }

    /**
     * Leaves out a chunk (`ifil`, `isng`, `INAM`, `smpl`, `sm24`, any pdta id,
     * or one of the LIST types `INFO`/`sdta`/`pdta`).
     */
    omitChunk(id: string): Sf2Builder {
        this._omitted.add(id);
        return this;
    }

    /**
     * Adds a raw chunk to LIST `listType` (`INFO`, `sdta` or `pdta`), after the
     * regular chunks or, with `atStart`, before them. Odd-sized data is followed
     * by a RIFF pad byte.
     */
    addExtraChunk(listType: string, id: string, data: Uint8Array, atStart: boolean = false): Sf2Builder {
        this._extra.push(new Sf2BuilderExtraChunk(listType, id, data, atStart));
        return this;
    }

    /** Overrides the order in which pdta sub-chunks are written. */
    setPdtaOrder(order: Array<string>): Sf2Builder {
        this._pdtaOrder = order;
        return this;
    }

    /** Replaces the `smpl` chunk payload with raw bytes (e.g. an Ogg stream); `shdr` values are still computed from the samples. */
    setSmplOverride(bytes: Uint8Array): Sf2Builder {
        this._smplOverride = bytes;
        return this;
    }

    /** Forces the declared `sm24` ckSize (the payload is zero-filled or truncated to match). */
    setSm24ChunkSize(size: number): Sf2Builder {
        this._sm24SizeOverride = size;
        return this;
    }

    /** Serialises the bank. */
    toUint8Array(): Uint8Array {
        const pool = this._layoutSamples();

        const body = new Sf2ByteWriter();
        body.fourCC('sfbk');
        if (!this._omitted.has('INFO')) {
            Sf2Builder._writeChunk(body, 'LIST', this._buildInfo());
        }
        if (!this._omitted.has('sdta')) {
            Sf2Builder._writeChunk(body, 'LIST', this._buildSdta(pool));
        }
        if (!this._omitted.has('pdta')) {
            Sf2Builder._writeChunk(body, 'LIST', this._buildPdta());
        }

        const out = new Sf2ByteWriter();
        Sf2Builder._writeChunk(out, 'RIFF', body.toUint8Array());
        return out.toUint8Array();
    }

    /** Serialises the bank into a standalone `ArrayBuffer` (as accepted by `Sf2SoundBank.load`). */
    toArrayBuffer(): ArrayBuffer {
        return this.toUint8Array().buffer as ArrayBuffer;
    }

    /**
     * Generates `length` points of a sine wave with `period` points per cycle and
     * peak amplitude `amplitude` (default 16384).
     */
    static sine(length: number, period: number, amplitude: number = 16384): Int16Array {
        const data = new Int16Array(length);
        for (let i = 0; i < length; i++) {
            data[i] = Math.round(amplitude * Math.sin((2 * Math.PI * i) / period));
        }
        return data;
    }

    /**
     * Locates the first chunk `id` in serialised RIFF bytes, descending into
     * RIFF/LIST containers. Intended for patching builder output in place.
     * @returns The byte offset of the chunk's data (its ckSize is at offset − 4), or −1.
     */
    static findChunkData(bytes: Uint8Array, id: string): number {
        return Sf2Builder._findIn(bytes, 12, bytes.length, id);
    }

    private static _findIn(bytes: Uint8Array, start: number, end: number, id: string): number {
        let o = start;
        while (o + 8 <= end) {
            const cid = String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
            const size = (bytes[o + 4] | (bytes[o + 5] << 8) | (bytes[o + 6] << 16) | (bytes[o + 7] << 24)) >>> 0;
            if (cid === id) {
                return o + 8;
            }
            if (cid === 'LIST') {
                const inner = Sf2Builder._findIn(bytes, o + 12, Math.min(end, o + 8 + size), id);
                if (inner >= 0) {
                    return inner;
                }
            }
            o += 8 + size + (size & 1);
        }
        return -1;
    }

    /** Generates `length` points of constant `value`. */
    static constant(length: number, value: number): Int16Array {
        const data = new Int16Array(length);
        data.fill(value);
        return data;
    }

    /**
     * Writes `ckID`, `ckSize` = `data.length` and the data, plus a zero pad byte
     * when the size is odd (SF2 §3.1).
     */
    private static _writeChunk(w: Sf2ByteWriter, id: string, data: Uint8Array): void {
        w.fourCC(id);
        w.u32(data.length);
        w.bytes(data);
        if ((data.length & 1) !== 0) {
            w.u8(0);
        }
    }

    /** Encodes a ZSTR with one or two terminating zeros so the total byte count is even (SF2 §5.2). */
    private static _zstr(s: string): Uint8Array {
        const len = s.length + 1 + ((s.length + 1) & 1);
        const b = new Uint8Array(len);
        for (let i = 0; i < s.length; i++) {
            b[i] = s.charCodeAt(i) & 0xff;
        }
        return b;
    }

    private static _versionBytes(major: number, minor: number): Uint8Array {
        const w = new Sf2ByteWriter();
        w.u16(major);
        w.u16(minor);
        return w.toUint8Array();
    }

    private _writeExtra(w: Sf2ByteWriter, listType: string, atStart: boolean): void {
        for (const e of this._extra) {
            if (e.listType === listType && e.atStart === atStart) {
                Sf2Builder._writeChunk(w, e.id, e.data);
            }
        }
    }

    private _buildInfo(): Uint8Array {
        const w = new Sf2ByteWriter();
        w.fourCC('INFO');
        this._writeExtra(w, 'INFO', true);
        if (!this._omitted.has('ifil')) {
            Sf2Builder._writeChunk(w, 'ifil', Sf2Builder._versionBytes(this._versionMajor, this._versionMinor));
        }
        if (!this._omitted.has('isng')) {
            Sf2Builder._writeChunk(w, 'isng', Sf2Builder._zstr(this._soundEngine));
        }
        if (!this._omitted.has('INAM')) {
            Sf2Builder._writeChunk(w, 'INAM', Sf2Builder._zstr(this._name));
        }
        for (const [id, text] of this._infoStrings) {
            Sf2Builder._writeChunk(w, id, Sf2Builder._zstr(text));
        }
        if (this._romVersionMajor >= 0) {
            Sf2Builder._writeChunk(w, 'iver', Sf2Builder._versionBytes(this._romVersionMajor, this._romVersionMinor));
        }
        this._writeExtra(w, 'INFO', false);
        return w.toUint8Array();
    }

    /** Assigns pool positions to every sample and returns the total pool size in data points. */
    private _layoutSamples(): number {
        let cursor = 0;
        for (const s of this._samples) {
            const o = s.options;
            const len = o.data.length;
            s.start = o.headerStart ?? cursor;
            s.end = o.headerEnd ?? cursor + len;
            s.loopStart = o.headerLoopStart ?? cursor + (o.loopStart ?? Sf2Builder.LoopGuard);
            s.loopEnd = o.headerLoopEnd ?? cursor + (o.loopEnd ?? len - Sf2Builder.LoopGuard);
            cursor += len + (o.padding ?? Sf2Builder.SamplePadding);
        }
        return cursor;
    }

    private _buildSdta(poolSize: number): Uint8Array {
        const w = new Sf2ByteWriter();
        w.fourCC('sdta');
        this._writeExtra(w, 'sdta', true);
        const smpl = new Sf2ByteWriter();
        const low = new Uint8Array(poolSize);
        let hasSm24 = false;
        let cursor = 0;
        for (const s of this._samples) {
            const o = s.options;
            for (let i = 0; i < o.data.length; i++) {
                smpl.u16(o.data[i]);
            }
            const lowBytes = o.sm24 ?? null;
            if (lowBytes !== null) {
                hasSm24 = true;
                low.set(lowBytes.subarray(0, o.data.length), cursor);
            }
            const pad = o.padding ?? Sf2Builder.SamplePadding;
            for (let i = 0; i < pad; i++) {
                smpl.u16(0);
            }
            cursor += o.data.length + pad;
        }
        if (!this._omitted.has('smpl')) {
            Sf2Builder._writeChunk(w, 'smpl', this._smplOverride ?? smpl.toUint8Array());
        }
        if ((hasSm24 || this._sm24SizeOverride >= 0) && !this._omitted.has('sm24')) {
            // SF2 §6.1/§6.2: ckSize is half the smpl size, rounded up to even (FluidSynth fluid_sffile.c:949).
            const size = this._sm24SizeOverride >= 0 ? this._sm24SizeOverride : poolSize + (poolSize & 1);
            const payload = new Uint8Array(size);
            payload.set(low.subarray(0, Math.min(size, low.length)), 0);
            Sf2Builder._writeChunk(w, 'sm24', payload);
        }
        this._writeExtra(w, 'sdta', false);
        return w.toUint8Array();
    }

    private _buildPdta(): Uint8Array {
        const phdr = new Sf2ByteWriter();
        const pbag = new Sf2ByteWriter();
        const pmod = new Sf2ByteWriter();
        const pgen = new Sf2ByteWriter();
        let bagCount = 0;
        let genCount = 0;
        let modCount = 0;
        for (const p of this._presets) {
            phdr.fixedString(p.name, 20);
            phdr.u16(p.program);
            phdr.u16(p.bank);
            phdr.u16(bagCount);
            phdr.u32(0);
            phdr.u32(0);
            phdr.u32(0);
            for (const z of p.zones()) {
                pbag.u16(genCount);
                pbag.u16(modCount);
                bagCount++;
                genCount += Sf2Builder._writeZoneRecords(z, pgen, pmod);
                modCount += z.modulators().length;
            }
        }
        phdr.fixedString('EOP', 20);
        phdr.u16(0);
        phdr.u16(0);
        phdr.u16(bagCount);
        phdr.u32(0);
        phdr.u32(0);
        phdr.u32(0);
        pbag.u16(genCount);
        pbag.u16(modCount);
        Sf2Builder._writeTerminalGenMod(pgen, pmod);

        const inst = new Sf2ByteWriter();
        const ibag = new Sf2ByteWriter();
        const imod = new Sf2ByteWriter();
        const igen = new Sf2ByteWriter();
        bagCount = 0;
        genCount = 0;
        modCount = 0;
        for (const i of this._instruments) {
            inst.fixedString(i.name, 20);
            inst.u16(bagCount);
            for (const z of i.zones()) {
                ibag.u16(genCount);
                ibag.u16(modCount);
                bagCount++;
                genCount += Sf2Builder._writeZoneRecords(z, igen, imod);
                modCount += z.modulators().length;
            }
        }
        inst.fixedString('EOI', 20);
        inst.u16(bagCount);
        ibag.u16(genCount);
        ibag.u16(modCount);
        Sf2Builder._writeTerminalGenMod(igen, imod);

        const shdr = new Sf2ByteWriter();
        for (const s of this._samples) {
            const o = s.options;
            shdr.fixedString(s.name, 20);
            shdr.u32(s.start);
            shdr.u32(s.end);
            shdr.u32(s.loopStart);
            shdr.u32(s.loopEnd);
            shdr.u32(o.sampleRate ?? 44100);
            shdr.u8(o.originalPitch ?? 60);
            shdr.u8(o.pitchCorrection ?? 0);
            shdr.u16(o.sampleLink ?? s.defaultLink);
            shdr.u16(o.sampleType ?? s.defaultType);
        }
        shdr.fixedString('EOS', 20);
        for (let i = 0; i < 26; i++) {
            shdr.u8(0);
        }

        const chunks = new Map<string, Uint8Array>();
        chunks.set('phdr', phdr.toUint8Array());
        chunks.set('pbag', pbag.toUint8Array());
        chunks.set('pmod', pmod.toUint8Array());
        chunks.set('pgen', pgen.toUint8Array());
        chunks.set('inst', inst.toUint8Array());
        chunks.set('ibag', ibag.toUint8Array());
        chunks.set('imod', imod.toUint8Array());
        chunks.set('igen', igen.toUint8Array());
        chunks.set('shdr', shdr.toUint8Array());

        const w = new Sf2ByteWriter();
        w.fourCC('pdta');
        this._writeExtra(w, 'pdta', true);
        for (const id of this._pdtaOrder) {
            const data = chunks.get(id);
            if (data !== undefined && !this._omitted.has(id)) {
                Sf2Builder._writeChunk(w, id, data);
            }
        }
        this._writeExtra(w, 'pdta', false);
        return w.toUint8Array();
    }

    /** Writes a zone's generator and modulator records; returns the generator count. */
    private static _writeZoneRecords(z: Sf2ZoneBuilder, gen: Sf2ByteWriter, mod: Sf2ByteWriter): number {
        const gens = z.generators();
        for (const g of gens) {
            gen.u16(g.oper);
            gen.u16(g.amountWord);
        }
        for (const m of z.modulators()) {
            mod.u16(m.srcOper);
            mod.u16(m.destOper);
            mod.u16(m.amount);
            mod.u16(m.amtSrcOper);
            mod.u16(m.transOper);
        }
        return gens.length;
    }

    private static _writeTerminalGenMod(gen: Sf2ByteWriter, mod: Sf2ByteWriter): void {
        for (let i = 0; i < Sf2Builder.GenSize; i++) {
            gen.u8(0);
        }
        for (let i = 0; i < Sf2Builder.ModSize; i++) {
            mod.u8(0);
        }
    }
}
