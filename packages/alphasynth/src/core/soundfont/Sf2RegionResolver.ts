import type { IModulator } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2Preset } from '@coderline/alphasynth/core/soundfont/Sf2Preset';
import { Sf2Modulator, Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import type {
    RawBag,
    RawGenerator,
    RawModulator,
    RawSampleHeader,
    RawSf2Data
} from '@coderline/alphasynth/core/soundfont/Sf2Structs';
import { ModulatorProcessor } from '@coderline/alphasynth/core/synthesis/ModulatorProcessor';

/**
 * @internal
 */
class ZoneData {
    readonly gens: Array<RawGenerator>;
    readonly mods: Array<RawModulator>;

    constructor(gens: Array<RawGenerator>, mods: Array<RawModulator>) {
        this.gens = gens;
        this.mods = mods;
    }
}

/**
 * The zones of one preset or instrument: the optional global zone (first zone without the terminal
 * generator) and the local zones (those ending in `Instrument` / `SampleID`).
 *
 * @internal
 */
class ZoneSet {
    globalZone: ZoneData | null = null;
    readonly locals: Array<ZoneData> = [];
}

/**
 * Converts the raw SF2 hydra into a flat list of fully resolved `Sf2Preset`
 * objects, each containing immutable `Sf2Region` instances ready for voice
 * playback.
 *
 * The resolver implements the four-layer SF2 generator merge algorithm
 * (SF2 §8.5):
 *   1. Instrument defaults (from `_buildDefaultGenerators`)
 *   2. Instrument global zone — overrides defaults
 *   3. Instrument local zone — overrides global
 *   4. Preset global zone — added to instrument result (restricted gens skipped)
 *   5. Preset local zone — added to instrument result (restricted gens skipped)
 *
 * Sample bounds are computed by combining `shdr` offsets with the fine/coarse
 * offset generators. Key and velocity ranges are intersected across the preset
 * and instrument zone pairs; zones with an empty intersection are discarded.
 *
 * Every instrument zone yields one region, including the zones of left/right
 * stereo samples: the font's own pan, tuning and range generators on each zone
 * place the channels (SF2 §7.10 p.29), as FluidSynth does. ROM samples
 * (`sfSampleType` bit 15) and samples with unknown type flags are skipped.
 *
 * Generator ordering follows SF2 §7.3-§7.9: `keyRange` is honoured only as the
 * first generator, `velRange` only first or directly after `keyRange`, and
 * generators after `Instrument`/`SampleID` are ignored. Zones other than the
 * first that lack the terminal generator are ignored.
 *
 * @internal
 */
export class Sf2RegionResolver {
    /**
     * Generator indices that are instrument-only and must never be applied
     * additively from preset zones (SF2 §8.5). Includes sample offsets, zone
     * matching operators (KeyRange, VelRange), and instrument-zone-only operators
     * (SampleID, SampleModes, ExclusiveClass, OverridingRootKey, Keynum, Velocity).
     */
    private static readonly _presetRestricted: Set<number> = new Set([
        0,
        1,
        2,
        3,
        4, // sample offsets
        12, // EndAddrsCoarseOffset
        41, // Instrument
        43, // KeyRange
        44, // VelRange
        45, // StartloopAddrsCoarseOffset
        46, // Keynum
        47, // Velocity
        50, // EndloopAddrsCoarseOffset
        53, // SampleID
        54, // SampleModes
        57, // ExclusiveClass
        58 // OverridingRootKey
    ]);

    private static _buildDefaultGenerators(): Float64Array {
        const gens = new Float64Array(61);
        // InitialFilterFc(8) = 13500
        gens[8] = 13500;
        // ScaleTuning(56) = 100
        gens[56] = 100;
        // OverridingRootKey(58) = -1
        gens[58] = -1;
        // Keynum(46) = -1, Velocity(47) = -1 — sentinel for "no override" (SF2 §8.1.3).
        // The spec allows valid override values in [0, 127]; −1 means the voice uses the
        // actual note-on key/velocity. Without this default, a zero-initialised value
        // would be interpreted as a forced key/velocity of 0.
        gens[46] = -1;
        gens[47] = -1;
        // KeyRange(43) = (127<<8)|0 = 32512
        gens[43] = 32512;
        // VelRange(44) = (127<<8)|0 = 32512
        gens[44] = 32512;
        // LFO delays
        gens[21] = -12000; // DelayModLFO
        gens[22] = 0; // FreqModLFO
        gens[23] = -12000; // DelayVibLFO
        gens[24] = 0; // FreqVibLFO
        // Mod envelope
        gens[25] = -12000; // DelayModEnv
        gens[26] = -12000; // AttackModEnv
        gens[30] = -12000; // ReleaseModEnv
        // Vol envelope
        gens[33] = -12000; // DelayVolEnv
        gens[34] = -12000; // AttackVolEnv
        gens[35] = -12000; // HoldVolEnv
        gens[36] = -12000; // DecayVolEnv
        gens[38] = -12000; // ReleaseVolEnv
        // Mod envelope (hold/decay — SF2 §8.1.3 Table 8-2)
        gens[27] = -12000; // HoldModEnv
        gens[28] = -12000; // DecayModEnv
        return gens;
    }

    /**
     * Builds the 10 SF2 default modulators (SF2 §8.4) from the shared template in
     * `ModulatorProcessor.createDefaultModulators`.
     */
    private static _buildDefaultModulators(): Array<Sf2Modulator> {
        const defaults = ModulatorProcessor.createDefaultModulators();
        const mods: Array<Sf2Modulator> = [];
        for (let i = 0; i < defaults.length; i++) {
            const d = defaults[i];
            mods.push(new Sf2Modulator(d.srcOper, d.destOper, d.amount, d.amtSrcOper, d.transOper));
        }
        return mods;
    }

    private static readonly _defaultGenerators: Float64Array = Sf2RegionResolver._buildDefaultGenerators();
    private static readonly _defaultModulators: Array<Sf2Modulator> = Sf2RegionResolver._buildDefaultModulators();

    /**
     * Copies the generators and modulators of one zone, dropping generators that SF2 §7.3-§7.9 says to
     * ignore: a `keyRange` that is not first, a `velRange` that is neither first nor directly after
     * `keyRange`, and everything after the `terminal` generator (FluidSynth fluid_sffile.c:1467, :1587, :2002).
     */
    private static _collectZoneData(
        gens: Array<RawGenerator>,
        mods: Array<RawModulator>,
        genStart: number,
        genEnd: number,
        modStart: number,
        modEnd: number,
        terminal: number
    ): ZoneData {
        const zoneGens: Array<RawGenerator> = [];
        for (let i = genStart; i < genEnd; i++) {
            const gen = gens[i];
            if (gen.oper === 43 && i !== genStart) {
                continue;
            }
            if (gen.oper === 44 && i !== genStart && !(i === genStart + 1 && gens[genStart].oper === 43)) {
                continue;
            }
            zoneGens.push(gen);
            if (gen.oper === terminal) {
                break;
            }
        }
        const zoneMods: Array<RawModulator> = [];
        for (let i = modStart; i < modEnd; i++) {
            zoneMods.push(mods[i]);
        }
        return new ZoneData(zoneGens, zoneMods);
    }

    /**
     * Splits bags `[bagStart, bagEnd)` into the global zone and the local zones. A zone lacking the
     * `terminal` generator is the global zone only when it is the first zone and is ignored otherwise
     * (SF2 §7.3, §7.7).
     */
    private static _buildZones(
        gens: Array<RawGenerator>,
        mods: Array<RawModulator>,
        bags: Array<RawBag>,
        bagStart: number,
        bagEnd: number,
        terminal: number
    ): ZoneSet {
        const set = new ZoneSet();
        for (let bi = bagStart; bi < bagEnd; bi++) {
            const zone = Sf2RegionResolver._collectZoneData(
                gens,
                mods,
                bags[bi].genIndex,
                bags[bi + 1].genIndex,
                bags[bi].modIndex,
                bags[bi + 1].modIndex,
                terminal
            );
            if (Sf2RegionResolver._findGenInZone(zone.gens, terminal) !== null) {
                set.locals.push(zone);
            } else if (bi === bagStart) {
                set.globalZone = zone;
            }
        }
        return set;
    }

    private static _findGenInZone(zoneGens: Array<RawGenerator>, oper: number): RawGenerator | null {
        for (let i = 0; i < zoneGens.length; i++) {
            if (zoneGens[i].oper === oper) {
                return zoneGens[i];
            }
        }
        return null;
    }

    /**
     * Resolves all presets in `rawData` into `Sf2Preset` objects.
     *
     * The terminal `EOP` preset header record (last entry in `phdr`) is
     * excluded from processing as required by the SF2 spec.
     *
     * @param rawData Fully parsed SF2 hydra from `Sf2Reader.parse`.
     * @param sampleDataArray Per-sample-header `ISampleData` array. For SF2,
     *   every entry references the same shared pool. For SF3, each entry is a
     *   separate `DecodedSampleData` instance (indices are 0-based).
     * @returns Array of resolved presets in `phdr` order.
     */
    static resolve(rawData: RawSf2Data, sampleDataArray: Array<ISampleData>): Array<Sf2Preset> {
        const presets: Array<Sf2Preset> = [];

        const phdrCount = rawData.presetHeaders.length;
        if (phdrCount < 2) {
            return presets;
        }

        // Iterate over all preset headers except the terminal EOP record
        for (let pi = 0; pi < phdrCount - 1; pi++) {
            const phdr = rawData.presetHeaders[pi];
            const nextPhdr = rawData.presetHeaders[pi + 1];

            // SF2 §7.2: a preset without zones is ignored.
            if (nextPhdr.bagIndex <= phdr.bagIndex) {
                continue;
            }

            const pZones = Sf2RegionResolver._buildZones(
                rawData.presetGens,
                rawData.presetMods,
                rawData.presetBags,
                phdr.bagIndex,
                nextPhdr.bagIndex,
                41
            );
            const pGlobalZone = pZones.globalZone;
            const regions: Array<Sf2Region> = [];

            for (let pz = 0; pz < pZones.locals.length; pz++) {
                const pZoneData = pZones.locals[pz];
                const instGen = Sf2RegionResolver._findGenInZone(pZoneData.gens, 41);
                if (instGen === null) {
                    continue;
                }

                const instrumentIndex = instGen.amount;

                const pKeyRangeGen = Sf2RegionResolver._findGenInZone(pZoneData.gens, 43);
                let pKeyLo = 0;
                let pKeyHi = 127;
                if (pKeyRangeGen !== null) {
                    pKeyLo = pKeyRangeGen.amountLo;
                    pKeyHi = pKeyRangeGen.amountHi;
                }

                const pVelRangeGen = Sf2RegionResolver._findGenInZone(pZoneData.gens, 44);
                let pVelLo = 0;
                let pVelHi = 127;
                if (pVelRangeGen !== null) {
                    pVelLo = pVelRangeGen.amountLo;
                    pVelHi = pVelRangeGen.amountHi;
                }

                if (instrumentIndex < 0 || instrumentIndex + 1 >= rawData.instHeaders.length) {
                    continue;
                }

                const iHdr = rawData.instHeaders[instrumentIndex];
                const iHdrNext = rawData.instHeaders[instrumentIndex + 1];
                const iZones = Sf2RegionResolver._buildZones(
                    rawData.instGens,
                    rawData.instMods,
                    rawData.instBags,
                    iHdr.bagIndex,
                    iHdrNext.bagIndex,
                    53
                );
                const iGlobalZone = iZones.globalZone;

                for (let iz = 0; iz < iZones.locals.length; iz++) {
                    const iZoneData = iZones.locals[iz];
                    const sampleGen = Sf2RegionResolver._findGenInZone(iZoneData.gens, 53);
                    if (sampleGen === null) {
                        continue;
                    }

                    const sampleIndex = sampleGen.amount;
                    if (sampleIndex < 0 || sampleIndex >= rawData.sampleHeaders.length) {
                        continue;
                    }

                    const shdr = rawData.sampleHeaders[sampleIndex];

                    // SF2 §7.10: bit 15 = ROM sample (never sounds); FluidSynth also drops unknown type flags
                    // (fluid_sfont.c:791-802). Mono/left/right/linked zones all play with their own generators.
                    if ((shdr.sampleType & 0x8000) !== 0 || (shdr.sampleType & ~0x801f) !== 0) {
                        continue;
                    }

                    // Merge generators
                    const gens = Sf2RegionResolver._defaultGenerators.slice();

                    if (iGlobalZone !== null) {
                        for (let g = 0; g < iGlobalZone.gens.length; g++) {
                            const gen = iGlobalZone.gens[g];
                            if (gen.oper < 61) {
                                gens[gen.oper] = gen.amount;
                            }
                        }
                    }

                    for (let g = 0; g < iZoneData.gens.length; g++) {
                        const gen = iZoneData.gens[g];
                        if (gen.oper < 61) {
                            gens[gen.oper] = gen.amount;
                        }
                    }

                    if (pGlobalZone !== null) {
                        for (let g = 0; g < pGlobalZone.gens.length; g++) {
                            const gen = pGlobalZone.gens[g];
                            if (gen.oper < 61 && !Sf2RegionResolver._presetRestricted.has(gen.oper)) {
                                gens[gen.oper] += gen.amount;
                            }
                        }
                    }

                    for (let g = 0; g < pZoneData.gens.length; g++) {
                        const gen = pZoneData.gens[g];
                        if (gen.oper < 61 && !Sf2RegionResolver._presetRestricted.has(gen.oper)) {
                            gens[gen.oper] += gen.amount;
                        }
                    }

                    // Compressed (Ogg) SF3 samples: bounds are placeholders (0) until decode fills them via
                    // Sf2SoundBank.decodeSamplesForPreset. All others index the shared PCM pool with absolute indices.
                    const compressed = rawData.isSf3 && (shdr.sampleType & 0x10) !== 0;
                    const sampleData = sampleDataArray[sampleIndex];
                    const poolLength = rawData.smplData.length;
                    if (!compressed && !Sf2RegionResolver._hasValidBounds(shdr, poolLength)) {
                        continue;
                    }
                    const sampleEnd = compressed
                        ? 0
                        : Sf2RegionResolver._clamp(shdr.end + gens[1] + gens[12] * 32768, 0, poolLength - 1);
                    const sampleStart = compressed
                        ? 0
                        : Sf2RegionResolver._clamp(shdr.start + gens[0] + gens[4] * 32768, 0, sampleEnd);
                    const rawLoopStart = shdr.startLoop + gens[2] + gens[45] * 32768;
                    const rawLoopEnd = shdr.endLoop + gens[3] + gens[50] * 32768;
                    const loopStart = compressed ? 0 : Sf2RegionResolver._clamp(rawLoopStart, sampleStart, sampleEnd);
                    const loopEnd = compressed ? 0 : Sf2RegionResolver._clamp(rawLoopEnd, loopStart, sampleEnd);
                    const sampleRate = Sf2RegionResolver._practicalSampleRate(shdr.sampleRate);

                    const iKeyRangeGen = Sf2RegionResolver._findGenInZone(iZoneData.gens, 43);
                    let iKeyLo = 0;
                    let iKeyHi = 127;
                    if (iKeyRangeGen !== null) {
                        iKeyLo = iKeyRangeGen.amountLo;
                        iKeyHi = iKeyRangeGen.amountHi;
                    }

                    const iVelRangeGen = Sf2RegionResolver._findGenInZone(iZoneData.gens, 44);
                    let iVelLo = 0;
                    let iVelHi = 127;
                    if (iVelRangeGen !== null) {
                        iVelLo = iVelRangeGen.amountLo;
                        iVelHi = iVelRangeGen.amountHi;
                    }

                    const finalKeyLo = Math.max(iKeyLo, pKeyLo);
                    const finalKeyHi = Math.min(iKeyHi, pKeyHi);
                    const finalVelLo = Math.max(iVelLo, pVelLo);
                    const finalVelHi = Math.min(iVelHi, pVelHi);
                    if (finalKeyLo > finalKeyHi || finalVelLo > finalVelHi) {
                        continue;
                    }

                    const modulators = Sf2RegionResolver._buildModulators(
                        iGlobalZone,
                        iZoneData,
                        pGlobalZone,
                        pZoneData
                    );

                    regions.push(
                        new Sf2Region(
                            gens,
                            sampleStart,
                            sampleEnd,
                            loopStart,
                            loopEnd,
                            finalKeyLo,
                            finalKeyHi,
                            finalVelLo,
                            finalVelHi,
                            modulators,
                            sampleData,
                            sampleRate,
                            Sf2RegionResolver._rootKey(gens[58], shdr.originalPitch),
                            shdr.pitchCorrection
                        )
                    );
                }
            }

            presets.push(new Sf2Preset(phdr.bank, phdr.preset, phdr.name, regions));
        }

        return presets;
    }

    /**
     * Root key of a sample: the OverridingRootKey generator when set, otherwise `byOriginalPitch`,
     * where 128-255 are illegal or "unpitched" and mean 60 (SF2 §7.10 p.29).
     */
    private static _rootKey(overridingRootKey: number, originalPitch: number): number {
        if (overridingRootKey >= 0) {
            return overridingRootKey > 127 ? 127 : overridingRootKey;
        }
        return originalPitch > 127 ? 60 : originalPitch;
    }

    /**
     * Whether a sample header's `dwStart`/`dwEnd` describe a non-empty range inside the
     * `smpl` pool (SF2 §7.10). Headers that fail are dropped, as FluidSynth does
     * (`fluid_sffile.c` `fluid_sffile_read_wav`). `dwEnd == pool length` is accepted
     * for fonts that omit the 46 guard points; the region end is clamped to the last
     * readable index.
     */
    private static _hasValidBounds(shdr: RawSampleHeader, poolLength: number): boolean {
        return shdr.end > shdr.start && shdr.end <= poolLength;
    }

    private static _clamp(value: number, lo: number, hi: number): number {
        return value < lo ? lo : value > hi ? hi : value;
    }

    /**
     * SF2 §7.10 `dwSampleRate`: zero and rates below the 400 Hz minimum are illegal and
     * replaced by 44100 Hz so the sample still advances. FluidSynth passes the rate through unchanged.
     */
    private static _practicalSampleRate(rate: number): number {
        return rate < 400 ? 44100 : rate;
    }

    /**
     * Builds the final merged modulator list for one region (SF2 §9.5.1).
     *
     * 1. Clone the 10 default modulators.
     * 2. Instrument global then local modulators replace an identical modulator (same
     *    srcOper/destOper/amtSrcOper) already in the list; an amount of 0 removes it.
     * 3. Preset global then local modulators are de-duplicated among themselves (a later identical
     *    modulator replaces an earlier one, §7.4 and §9.5.1) and then added on top of the instrument list.
     * 4. Modulator chains (§9.5.4) of each zone follow, outside the replace rules.
     *
     * Modulators with reserved or illegal sources or an unknown destination are ignored (§8.2.1, §8.2.4).
     */
    private static _buildModulators(
        iGlobalZone: ZoneData | null,
        iZoneData: ZoneData,
        pGlobalZone: ZoneData | null,
        pZoneData: ZoneData
    ): Array<IModulator> {
        const list: Array<Sf2Modulator> = [];
        for (let i = 0; i < Sf2RegionResolver._defaultModulators.length; i++) {
            const m = Sf2RegionResolver._defaultModulators[i];
            list.push(new Sf2Modulator(m.srcOper, m.destOper, m.amount, m.amtSrcOper, m.transOper));
        }

        const zones: Array<ZoneData | null> = [iGlobalZone, iZoneData];
        for (let z = 0; z < zones.length; z++) {
            const zone = zones[z];
            if (zone === null) {
                continue;
            }
            for (let i = 0; i < zone.mods.length; i++) {
                const m = zone.mods[i];
                if (!Sf2RegionResolver._isPlainModulator(m)) {
                    continue;
                }
                const idx = Sf2RegionResolver._findModIndex(list, m.srcOper, m.destOper, m.amtSrcOper);
                if (idx >= 0) {
                    if (m.amount !== 0) {
                        list[idx] = new Sf2Modulator(m.srcOper, m.destOper, m.amount, m.amtSrcOper, m.transOper);
                    } else {
                        list.splice(idx, 1);
                    }
                } else {
                    list.push(new Sf2Modulator(m.srcOper, m.destOper, m.amount, m.amtSrcOper, m.transOper));
                }
            }
        }

        const presetMods: Array<Sf2Modulator> = [];
        const presetZones: Array<ZoneData | null> = [pGlobalZone, pZoneData];
        for (let z = 0; z < presetZones.length; z++) {
            const zone = presetZones[z];
            if (zone === null) {
                continue;
            }
            for (let i = 0; i < zone.mods.length; i++) {
                const m = zone.mods[i];
                if (!Sf2RegionResolver._isPlainModulator(m)) {
                    continue;
                }
                const idx = Sf2RegionResolver._findModIndex(presetMods, m.srcOper, m.destOper, m.amtSrcOper);
                const mod = new Sf2Modulator(m.srcOper, m.destOper, m.amount, m.amtSrcOper, m.transOper);
                if (idx >= 0) {
                    presetMods[idx] = mod;
                } else {
                    presetMods.push(mod);
                }
            }
        }

        const result: Array<IModulator> = [];
        for (let i = 0; i < list.length; i++) {
            result.push(list[i]);
        }
        for (let i = 0; i < presetMods.length; i++) {
            if (presetMods[i].amount !== 0) {
                result.push(presetMods[i]);
            }
        }

        const allZones: Array<ZoneData | null> = [iGlobalZone, iZoneData, pGlobalZone, pZoneData];
        for (let z = 0; z < allZones.length; z++) {
            const zone = allZones[z];
            if (zone !== null) {
                Sf2RegionResolver._appendChains(zone.mods, result);
            }
        }
        return result;
    }

    /** True for a modulator with valid sources and a generator destination that takes part in the replace rules. */
    private static _isPlainModulator(m: RawModulator): boolean {
        return (
            m.destOper >= 0 &&
            m.destOper < GeneratorType.COUNT &&
            ModulatorProcessor.isValidSource(m.srcOper, false) &&
            ModulatorProcessor.isValidSource(m.amtSrcOper, false)
        );
    }

    /**
     * Appends the valid modulator chains of one zone (SF2 §9.5.4) to `result`, feeders before the
     * modulators they feed, with link destinations rewritten to absolute indices in `result`.
     *
     * A link destination (bit 15 set) addresses a modulator of the same zone by its index in the
     * zone's list. Modulators are dropped when the target is out of range, is not a 'link' receiver,
     * is part of a cycle, or when a receiver has no feeder left.
     */
    private static _appendChains(mods: Array<RawModulator>, result: Array<IModulator>): void {
        const n = mods.length;
        const alive = new Array<boolean>(n);
        const involved = new Array<boolean>(n);
        const target = new Array<number>(n);
        for (let i = 0; i < n; i++) {
            const m = mods[i];
            const isLink = (m.destOper & ModulatorProcessor.LinkFlag) !== 0;
            const receiver = (m.srcOper & 0xff) === ModulatorProcessor.LinkSource;
            involved[i] = isLink || receiver;
            target[i] = isLink ? m.destOper & 0x7fff : -1;
            alive[i] =
                involved[i] &&
                (isLink ? target[i] < n && target[i] !== i : m.destOper >= 0 && m.destOper < GeneratorType.COUNT) &&
                ModulatorProcessor.isValidSource(m.srcOper, true) &&
                ModulatorProcessor.isValidSource(m.amtSrcOper, false);
        }

        let changed = true;
        while (changed) {
            changed = false;
            const fed = new Array<boolean>(n);
            for (let i = 0; i < n; i++) {
                fed[i] = false;
            }
            for (let i = 0; i < n; i++) {
                if (alive[i] && target[i] >= 0) {
                    const t = target[i];
                    if (!alive[t] || (mods[t].srcOper & 0xff) !== ModulatorProcessor.LinkSource) {
                        alive[i] = false;
                        changed = true;
                    } else {
                        fed[t] = true;
                    }
                }
            }
            for (let i = 0; i < n; i++) {
                if (alive[i] && (mods[i].srcOper & 0xff) === ModulatorProcessor.LinkSource && !fed[i]) {
                    alive[i] = false;
                    changed = true;
                }
            }
            // Kahn ordering over the surviving links; whatever it cannot order sits on a cycle.
            const indegree = new Array<number>(n);
            for (let i = 0; i < n; i++) {
                indegree[i] = 0;
            }
            for (let i = 0; i < n; i++) {
                if (alive[i] && target[i] >= 0) {
                    indegree[target[i]]++;
                }
            }
            const order: Array<number> = [];
            for (let i = 0; i < n; i++) {
                if (alive[i] && indegree[i] === 0) {
                    order.push(i);
                }
            }
            for (let k = 0; k < order.length; k++) {
                const t = target[order[k]];
                if (t >= 0 && --indegree[t] === 0) {
                    order.push(t);
                }
            }
            for (let i = 0; i < n; i++) {
                if (alive[i] && order.indexOf(i) < 0) {
                    alive[i] = false;
                    changed = true;
                }
            }
            if (!changed) {
                const position = new Array<number>(n);
                for (let k = 0; k < order.length; k++) {
                    position[order[k]] = result.length + k;
                }
                for (let k = 0; k < order.length; k++) {
                    const m = mods[order[k]];
                    const dest =
                        target[order[k]] >= 0 ? ModulatorProcessor.LinkFlag | position[target[order[k]]] : m.destOper;
                    result.push(new Sf2Modulator(m.srcOper, dest, m.amount, m.amtSrcOper, m.transOper));
                }
            }
        }
    }

    /**
     * Finds the index of an existing modulator in `list` that matches the
     * SF2-identity triplet (srcOper, destOper, amtSrcOper).
     * Returns -1 if no match is found.
     */
    private static _findModIndex(
        list: Array<Sf2Modulator>,
        srcOper: number,
        destOper: number,
        amtSrcOper: number
    ): number {
        for (let i = 0; i < list.length; i++) {
            const m = list[i];
            if (m.srcOper === srcOper && m.destOper === destOper && m.amtSrcOper === amtSrcOper) {
                return i;
            }
        }
        return -1;
    }
}
