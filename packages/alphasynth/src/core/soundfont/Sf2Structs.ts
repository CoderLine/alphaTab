/**
 * Raw data container for one `phdr` record (SF2 §7.2, 38 bytes).
 *
 * Each record describes one preset entry in the hydra. `bagIndex` is the
 * starting index into `pbag[]` for this preset's zones; the end index is
 * derived from the next `phdr` record's `bagIndex`.
 *
 * @internal
 */
export class RawPresetHeader {
    name: string = '';
    /** MIDI program number (0–127). */
    preset: number = 0;
    /** MIDI bank number (0–127 melodic, 128 percussion). */
    bank: number = 0;
    /** Index into `pbag[]` for the first zone of this preset. */
    bagIndex: number = 0;
}

/**
 * Raw data container for one `pbag` or `ibag` record (SF2 §7.3/§7.7, 4 bytes).
 *
 * A bag links a zone to its generators and modulators by storing the start
 * index into the corresponding `pgen`/`igen` and `pmod`/`imod` arrays.
 * The end index is derived from the next bag record's index fields.
 *
 * @internal
 */
export class RawBag {
    /** Index into the generator array (`pgen` or `igen`) for this zone. */
    genIndex: number = 0;
    /** Index into the modulator array (`pmod` or `imod`) for this zone. */
    modIndex: number = 0;
}

/**
 * Raw data container for one `pmod` or `imod` record (SF2 §8.2, 10 bytes).
 *
 * Fields mirror `sfModList` exactly. `amount` is stored as a signed 16-bit
 * integer in the binary and must be interpreted as signed after parsing.
 *
 * @internal
 */
export class RawModulator {
    srcOper: number = 0;
    destOper: number = 0;
    /** Signed 16-bit scale factor. */
    amount: number = 0;
    amtSrcOper: number = 0;
    transOper: number = 0;
}

/**
 * Raw data container for one `pgen` or `igen` record (SF2 §8.1, 4 bytes).
 *
 * `oper` is the generator index (a `GeneratorType` value). For most generators
 * `amount` is a signed 16-bit integer. For `KeyRange` (43) and `VelRange` (44),
 * the amount field encodes `(hi << 8) | lo`; the individual bytes are also
 * stored in `amountLo` and `amountHi` for direct range comparisons.
 *
 * @internal
 */
export class RawGenerator {
    oper: number = 0;
    /** Signed 16-bit amount; for KeyRange/VelRange this is `(hi << 8) | lo`. */
    amount: number = 0;
    /** Low byte of the amount word (key/velocity range lower bound). */
    amountLo: number = 0;
    /** High byte of the amount word (key/velocity range upper bound). */
    amountHi: number = 0;
}

/**
 * Raw data container for one `inst` record (SF2 §7.6, 22 bytes).
 *
 * `bagIndex` points into `ibag[]` exactly as `RawPresetHeader.bagIndex`
 * points into `pbag[]`.
 *
 * @internal
 */
export class RawInstrumentHeader {
    name: string = '';
    /** Index into `ibag[]` for the first zone of this instrument. */
    bagIndex: number = 0;
}

/**
 * Raw data container for one `shdr` record (SF2 §7.10, 46 bytes).
 *
 * Stores the metadata for a single sample waveform within the `smpl` chunk.
 * `start`, `end`, `startLoop`, and `endLoop` are absolute sample-frame indices
 * into the shared `smpl` pool. `originalPitch` is the MIDI note number at
 * which the sample was recorded; `pitchCorrection` is a fine-tuning offset
 * in cents (±99) to compensate for recording imprecision.
 *
 * @internal
 */
export class RawSampleHeader {
    name: string = '';
    /** Absolute index of the first sample frame in `smpl`. */
    start: number = 0;
    /** Absolute index one past the last sample frame in `smpl`. */
    end: number = 0;
    /** Absolute index of the loop start frame. */
    startLoop: number = 0;
    /** Absolute index of the loop end frame. */
    endLoop: number = 0;
    /** Native sample rate in Hz. */
    sampleRate: number = 0;
    /** MIDI note number at which the sample was recorded (0–127). */
    originalPitch: number = 0;
    /** Fine-tuning correction in cents applied to `originalPitch` (−99 to +99). */
    pitchCorrection: number = 0;
    /** Index into `shdr[]` of the paired stereo channel, or 0 for mono. */
    sampleLink: number = 0;
    /** `SampleLinkType` flags indicating mono/stereo/ROM classification. */
    sampleType: number = 0;
}

/**
 * Aggregate of all parsed hydra sub-chunks from one SF2/SF3 file.
 *
 * Produced by `Sf2Reader.parse` and consumed by `Sf2RegionResolver.resolve`.
 * The nine array fields correspond to the nine named sub-chunks of the SF2
 * `pdta` LIST chunk plus the `smpl` chunk from `sdta`. The `EOP`/`EOI`/`EOS`
 * terminal records are included in the arrays as parsed; callers must skip
 * them (last record of each list).
 *
 * @internal
 */
export class RawSf2Data {
    /** Sound bank name from the `INAM` INFO chunk. */
    name: string = '';
    /**
     * Raw PCM sample pool as 16-bit signed integers: a view over the `smpl` chunk. For SF3 it covers
     * the same bytes as `smplRaw`; only uncompressed samples are read through it.
     */
    smplData: Int16Array = new Int16Array(0);
    /**
     * `true` for SF3: `ifil` major version 3 or any sample header flagged as Ogg-compressed
     * (`sfSampleType` bit 4). Individual samples of an SF3 may still be uncompressed PCM.
     */
    isSf3: boolean = false;
    /** `ifil` major version; 0 while no `ifil` chunk was seen. */
    versionMajor: number = 0;
    /** `ifil` minor version. */
    versionMinor: number = 0;
    /** Four-character ids of all leaf chunks present in the file. */
    chunkIds: Set<string> = new Set<string>();
    /** Least-significant bytes of 24-bit samples (`sm24`), or `null` when absent or not applicable. */
    sm24Data: Uint8Array | null = null;
    /**
     * Raw bytes of the `smpl` chunk, stored for SF3 banks so that `Sf2SampleData`
     * can feed individual OGG streams to an `IOggVorbisDecoder` on demand.
     * Empty (`length === 0`) for SF2 banks.
     */
    smplRaw: Uint8Array = new Uint8Array(0);
    presetHeaders: Array<RawPresetHeader> = [];
    presetBags: Array<RawBag> = [];
    presetMods: Array<RawModulator> = [];
    presetGens: Array<RawGenerator> = [];
    instHeaders: Array<RawInstrumentHeader> = [];
    instBags: Array<RawBag> = [];
    instMods: Array<RawModulator> = [];
    instGens: Array<RawGenerator> = [];
    sampleHeaders: Array<RawSampleHeader> = [];
}
