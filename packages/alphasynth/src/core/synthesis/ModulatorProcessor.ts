import type { IModulator } from '@coderline/alphasynth/core/bank/IRegion';
import { MathTables } from '@coderline/alphasynth/core/core/MathTables';
import { GeneratorType, TransformType } from '@coderline/alphasynth/core/core/SynthTypes';
import type { Channel } from '@coderline/alphasynth/core/synthesis/Channel';

/**
 * SF2 modulator curve type, extracted from bits 10–11 of sfModSrcOper (SF2 §8.2.1).
 *
 * @internal
 */
enum ModulatorCurve {
    Linear = 0,
    Concave = 1,
    Convex = 2,
    Switch = 3
}

/**
 * Mutable modulator record that satisfies the IModulator interface.
 *
 * Fields mirror the SF2 `sfModList` binary layout. Being a concrete class with
 * mutable public fields makes instances suitable for pooling — callers can
 * overwrite fields in-place rather than constructing new objects each merge.
 *
 * @internal
 */
export class ResolvedModulator implements IModulator {
    /** Source controller descriptor (sfModSrcOper): index, curve type, polarity, direction. */
    srcOper: number = 0;
    /** Destination generator index (sfModDestOper), matching a GeneratorType value. */
    destOper: number = 0;
    /** Signed scale factor applied to the curved source value. */
    amount: number = 0;
    /** Secondary (amount) source descriptor; 0 means secondary evaluates to 1.0. */
    amtSrcOper: number = 0;
    /** Output transform (sfModTransOper); see TransformType. */
    transOper: number = 0;
}

/**
 * Stateless SF2 modulator engine (SF2 §8.2, §9.5).
 *
 * Provides the default modulator template, source validation used when regions are resolved,
 * and `evaluate`, which turns a region's modulator list plus live MIDI state into per-generator
 * contribution offsets.
 *
 * Source values follow SF2 §9.5.3 Table 2 and FluidSynth `fluid_mod.c`: 7-bit sources span
 * [0, 127/128], the pitch wheel [0, 16383/16384]; curves index their 128-entry tables with the
 * integer part of 128·x, so negative and bipolar directions are exact. The pitch wheel (14) and
 * its sensitivity (16) are ordinary sources; default modulator #10 turns them into pitch.
 *
 * `createDefaultModulators` / `mergeModulators` are the reference implementation of the
 * default list and the instrument-level merge used by tests and `SfSpecTestRunner`;
 * `Sf2RegionResolver` builds the engine's lists from the same default template.
 *
 * @internal
 */
export class ModulatorProcessor {
    /**
     * Flat Int32Array encoding the 10 default modulator field tuples, built once at
     * class-load time. Layout per entry (5 consecutive values):
     *   [srcOper, destOper, amount, amtSrcOper, transOper]
     *
     * `createDefaultModulators` copies from this template into fresh `ResolvedModulator`
     * objects, avoiding repeated `makeSrcOper` bit-shift computations on every zone
     * resolution and eliminating incremental `Array.push` reallocations.
     */
    private static readonly _defaultTemplate: Int32Array = ModulatorProcessor._buildDefaultTemplate();

    private static _buildDefaultTemplate(): Int32Array {
        const src = (index: number, isCC: number, direction: number, polarity: number, curve: ModulatorCurve): number =>
            (curve << 10) | (polarity << 9) | (direction << 8) | (isCC << 7) | index;

        const L = TransformType.Linear;
        // 10 entries × 5 fields = 50 values; SF2 §8.4 default modulators 1–10.
        return new Int32Array([
            // #1 Velocity → InitialAttenuation: concave, negative, unipolar
            src(2, 0, 1, 0, ModulatorCurve.Concave),
            GeneratorType.InitialAttenuation,
            960,
            0,
            L,
            // #2 Velocity → InitialFilterFc: linear, negative, unipolar
            src(2, 0, 1, 0, ModulatorCurve.Linear),
            GeneratorType.InitialFilterFc,
            -2400,
            0,
            L,
            // #3 ChannelPressure → VibLfoToPitch: linear, positive, unipolar
            src(13, 0, 0, 0, ModulatorCurve.Linear),
            GeneratorType.VibLfoToPitch,
            50,
            0,
            L,
            // #4 CC1 (Mod Wheel) → VibLfoToPitch: linear, positive, unipolar (SF2 2.04: vibrato LFO)
            src(1, 1, 0, 0, ModulatorCurve.Linear),
            GeneratorType.VibLfoToPitch,
            50,
            0,
            L,
            // #5 CC7 (Volume) → InitialAttenuation: concave, negative, unipolar
            src(7, 1, 1, 0, ModulatorCurve.Concave),
            GeneratorType.InitialAttenuation,
            960,
            0,
            L,
            // #6 CC10 (Pan) → Pan: linear, positive, BIPOLAR. The amount is 500 (the pan generator's
            // own ±500 range), not the §8.4.6 text's 1000, as FluidSynth (fluid_synth.c:454-457) and hardware.
            src(10, 1, 0, 1, ModulatorCurve.Linear),
            GeneratorType.Pan,
            500,
            0,
            L,
            // #7 CC11 (Expression) → InitialAttenuation: concave, negative, unipolar
            src(11, 1, 1, 0, ModulatorCurve.Concave),
            GeneratorType.InitialAttenuation,
            960,
            0,
            L,
            // #8 CC91 → ReverbEffectsSend: linear, positive, unipolar
            src(91, 1, 0, 0, ModulatorCurve.Linear),
            GeneratorType.ReverbEffectsSend,
            200,
            0,
            L,
            // #9 CC93 → ChorusEffectsSend: linear, positive, unipolar
            src(93, 1, 0, 0, ModulatorCurve.Linear),
            GeneratorType.ChorusEffectsSend,
            200,
            0,
            L,
            // #10 PitchWheel → FineTune: bipolar linear, amount source = pitch wheel sensitivity
            src(14, 0, 0, 1, ModulatorCurve.Linear),
            GeneratorType.FineTune,
            12700,
            src(16, 0, 0, 0, ModulatorCurve.Linear),
            L
        ]);
    }

    /**
     * Builds a fresh copy of the 10 SF2 default modulators (SF2 §8.4).
     *
     * @returns New array of 10 independent ResolvedModulator instances.
     */
    static createDefaultModulators(): Array<ResolvedModulator> {
        const Count = 10;
        const mods = new Array<ResolvedModulator>(Count);
        const tpl = ModulatorProcessor._defaultTemplate;
        for (let i = 0; i < Count; i++) {
            const base = i * 5;
            const m = new ResolvedModulator();
            m.srcOper = tpl[base];
            m.destOper = tpl[base + 1];
            m.amount = tpl[base + 2];
            m.amtSrcOper = tpl[base + 3];
            m.transOper = tpl[base + 4];
            mods[i] = m;
        }
        return mods;
    }

    /**
     * Builds a fresh copy of the 10 SF2 default modulators (SF2 §8.4) typed as `IModulator`,
     * e.g. for a synthetic region's `modulators`.
     */
    static createDefaultModulatorList(): Array<IModulator> {
        const mods = ModulatorProcessor.createDefaultModulators();
        const list: Array<IModulator> = [];
        for (let i = 0; i < mods.length; i++) {
            list.push(mods[i]);
        }
        return list;
    }

    /**
     * Merges default, instrument-zone, and preset-zone modulator lists into a single list
     * following SF2 §8.5 merge semantics.
     *
     * Rules applied in order:
     * - Instrument mod matching a default by (srcOper, destOper, amtSrcOper) triple and
     *   amount ≠ 0 → replaces the default.
     * - Instrument mod matching a default with amount = 0 → cancels (removes) the default.
     * - Instrument mod with no matching default triple → appended as a new modulator.
     * - Preset mods are always appended regardless of triple (additive; never replace).
     *   The engine's `Sf2RegionResolver` additionally de-duplicates preset modulators (SF2 §9.5.1).
     *
     * @param defaults       The SF2 default modulators from `createDefaultModulators()`.
     * @param instrumentMods Instrument-zone modulators parsed from the SF2 record.
     * @param presetMods     Preset-zone modulators parsed from the SF2 record.
     * @param outMerged      Output array; cleared and filled in-place.
     * @returns Number of modulators written to outMerged.
     */
    static mergeModulators(
        defaults: Array<ResolvedModulator>,
        instrumentMods: Array<IModulator>,
        presetMods: Array<IModulator>,
        outMerged: Array<ResolvedModulator>
    ): number {
        // Write cursor: tracks the live count within outMerged.
        // ResolvedModulator objects beyond the cursor are retained as a reuse pool —
        // overwritten on the next call instead of being constructed anew.
        let w = 0;

        // Phase 1: seed from defaults
        for (let i = 0; i < defaults.length; i++) {
            const d = defaults[i];
            w = ModulatorProcessor._writeSlot(outMerged, w, d.srcOper, d.destOper, d.amount, d.amtSrcOper, d.transOper);
        }

        // Phase 2: apply instrument modulators — replace/cancel defaults, append novel ones
        for (let i = 0; i < instrumentMods.length; i++) {
            const inst = instrumentMods[i];
            let foundIdx = -1;
            for (let j = 0; j < w; j++) {
                const m = outMerged[j];
                if (m.srcOper === inst.srcOper && m.destOper === inst.destOper && m.amtSrcOper === inst.amtSrcOper) {
                    foundIdx = j;
                    break;
                }
            }

            if (foundIdx >= 0) {
                if (inst.amount === 0) {
                    // Cancel: swap matched slot with the last live slot and retract cursor.
                    // Modulator order is insignificant so reordering is safe.
                    const last = w - 1;
                    if (foundIdx !== last) {
                        const tmp = outMerged[foundIdx];
                        outMerged[foundIdx] = outMerged[last];
                        outMerged[last] = tmp;
                    }
                    w--;
                } else {
                    // Replace: overwrite only the mutable fields; triple stays the same.
                    outMerged[foundIdx].amount = inst.amount;
                    outMerged[foundIdx].transOper = inst.transOper;
                }
            } else {
                // Novel: append a new entry (reuses pool slot if available).
                w = ModulatorProcessor._writeSlot(
                    outMerged,
                    w,
                    inst.srcOper,
                    inst.destOper,
                    inst.amount,
                    inst.amtSrcOper,
                    inst.transOper
                );
            }
        }

        // Phase 3: preset modulators are always additive — never replace
        for (let i = 0; i < presetMods.length; i++) {
            const preset = presetMods[i];
            w = ModulatorProcessor._writeSlot(
                outMerged,
                w,
                preset.srcOper,
                preset.destOper,
                preset.amount,
                preset.amtSrcOper,
                preset.transOper
            );
        }

        // Trim to the live count; objects beyond w remain as unused pool slots.
        while (outMerged.length > w) {
            outMerged.pop();
        }
        return w;
    }

    /**
     * Whether a modulator source descriptor is valid (SF2 §8.2.1, §8.2.4, §7.8). Invalid sources
     * make the whole modulator ignored. CC LSBs 33–63 are accepted (FluidSynth `fluid_mod.c:655`).
     *
     * @param oper         sfModSrcOper value.
     * @param allowLink    True for the primary source of a modulator that receives a link (source 127).
     */
    static isValidSource(oper: number, allowLink: boolean): boolean {
        if (((oper >>> 10) & 0x3f) > ModulatorCurve.Switch) {
            return false;
        }
        const index = oper & 0x7f;
        if (((oper >>> 7) & 1) === 1) {
            return !(
                index === 0 ||
                index === 6 ||
                index === 32 ||
                index === 38 ||
                (index >= 98 && index <= 101) ||
                index >= 120
            );
        }
        return (
            index === 0 ||
            index === 2 ||
            index === 3 ||
            index === 10 ||
            index === 13 ||
            index === 14 ||
            index === 16 ||
            (allowLink && index === ModulatorProcessor.LinkSource)
        );
    }

    /** General-controller index of the 'link' source (SF2 §8.2.1 item 127). */
    static readonly LinkSource: number = 127;

    /** Bit set in `destOper` when the destination is another modulator rather than a generator (SF2 §8.2.4). */
    static readonly LinkFlag: number = 0x8000;

    /**
     * Length of the `scratch` array `evaluate` needs for a list of `count` modulators.
     */
    static scratchLength(count: number): number {
        return count + 2;
    }

    /**
     * Evaluates all modulators and accumulates per-generator contribution offsets.
     *
     * Zeroes `outContrib` first, then for each modulator [0, count):
     *  1. Evaluates primary source (srcOper) and secondary/amount source (amtSrcOper).
     *  2. Computes: primaryCurved × secondaryCurved × amount.
     *  3. Applies `TransformType.AbsoluteValue` if set.
     *  4. Accumulates into `outContrib[destOper]`, or into the link input of the target modulator
     *     when `destOper` carries `LinkFlag`.
     *
     * Linked modulators must appear after the modulators that feed them (the region resolver
     * orders them so). A link input is the sum of its feeders' outputs, clamped to [0, 127] and read as a
     * 7-bit source. Modulators whose `destOper` is out of range are skipped.
     *
     * @param modulators  Merged modulator list (from `mergeModulators` or `IRegion.modulators`).
     * @param count       Number of entries in `modulators` to evaluate.
     * @param channel     MIDI channel supplying CC values and pitch bend state.
     * @param key         Key number seen by the key source (0–127).
     * @param velocity    Velocity seen by the velocity source (0–127).
     * @param outContrib  Pre-allocated Float64Array of length `GeneratorType.COUNT`; zeroed then filled.
     * @param scratch     Working storage of at least `scratchLength(count)` elements, overwritten; the
     *                    call allocates its own when it is null or shorter.
     */
    static evaluate(
        modulators: Array<IModulator>,
        count: number,
        channel: Channel,
        key: number,
        velocity: number,
        outContrib: Float64Array,
        scratch: Float64Array | null = null
    ): void {
        outContrib.fill(0);
        let work = scratch;
        if (work === null || work.length < ModulatorProcessor.scratchLength(count)) {
            work = new Float64Array(ModulatorProcessor.scratchLength(count));
        }
        // Source values come back through `work` rather than as return values: on the JS target a
        // floating-point return value is boxed whenever the call is not inlined. Layout: [0] primary
        // source, [1] secondary source, [2 + i] link input of modulator i (zeroed on the first link).
        let linked = false;

        for (let i = 0; i < count; i++) {
            const mod = modulators[i];
            const dest = mod.destOper;
            const isLink = (dest & ModulatorProcessor.LinkFlag) !== 0;

            if (isLink) {
                if ((dest & 0x7fff) >= count) {
                    continue;
                }
            } else if (dest < 0 || dest >= GeneratorType.COUNT) {
                continue;
            }

            ModulatorProcessor._evaluateSource(mod.srcOper, channel, key, velocity, work, linked ? 2 + i : -1, 0);
            const primary = work[0];
            // amtSrcOper=0 means "no controller" — secondary is the multiplicative identity 1.0.
            let secondary = 1.0;
            if (mod.amtSrcOper !== 0) {
                ModulatorProcessor._evaluateSource(mod.amtSrcOper, channel, key, velocity, work, -1, 1);
                secondary = work[1];
            }

            let output = primary * secondary * mod.amount;

            if (mod.transOper === TransformType.AbsoluteValue) {
                output = Math.abs(output);
            }

            if (isLink) {
                if (!linked) {
                    for (let j = 0; j < count; j++) {
                        work[2 + j] = 0;
                    }
                    linked = true;
                }
                work[2 + (dest & 0x7fff)] += output;
            } else {
                outContrib[dest] += output;
            }
        }
    }

    /**
     * Evaluates a single modulator source descriptor to a scalar (SF2 §8.2, §9.5.3 Table 2) and
     * writes it to `work[outIndex]`.
     *
     * Bit layout of `oper`: bits 0–6 source index (CC number or general-controller enum), bit 7
     * 1 = MIDI CC, bit 8 1 = descending, bit 9 1 = bipolar, bits 10–15 curve (0 linear, 1 concave,
     * 2 convex, 3 switch).
     *
     * General controllers: 0 none (constant 1), 2 velocity, 3 key, 10 poly pressure (no per-key
     * pressure state, reads 0), 13 channel pressure, 14 pitch wheel (14-bit), 16 pitch wheel
     * sensitivity in semitones, 127 link input (`work[linkSlot]`, 0 when `linkSlot` is negative).
     *
     * The raw value is normalised by its range (128 for 7-bit sources, so the maximum maps to 127/128);
     * curve tables are indexed by the integer part of 128·x as FluidSynth `fluid_mod.c:309-400` does,
     * mirrored for negative values and capped at the maximum for positive ones.
     *
     * Writes the curved source value: [0, 127/128] unipolar or [−1, 127/128] bipolar.
     */
    private static _evaluateSource(
        oper: number,
        channel: Channel,
        key: number,
        velocity: number,
        work: Float64Array,
        linkSlot: number,
        outIndex: number
    ): void {
        const index = oper & 0x7f;
        const direction = (oper >>> 8) & 1;
        const polarity = (oper >>> 9) & 1;
        const curveType = (oper >>> 10) & 3;

        let raw: number;
        let range = 128.0;
        if (((oper >>> 7) & 1) === 1) {
            raw = channel.ccValues[index];
        } else {
            switch (index) {
                case 0:
                    // SF2 §8.2.2: "No Controller" is a constant 1.0 regardless of
                    // direction, polarity, or curve flags.
                    work[outIndex] = 1.0;
                    return;
                case 2:
                    raw = velocity;
                    break;
                case 3:
                    raw = key;
                    break;
                case 13:
                    raw = channel.channelPressure;
                    break;
                case 14:
                    raw = channel.pitchBendValue;
                    range = 16384.0;
                    break;
                case 16:
                    raw = channel.pitchBendSensitivitySemitones;
                    break;
                case ModulatorProcessor.LinkSource: {
                    const linkValue = linkSlot < 0 ? 0 : work[linkSlot];
                    raw = linkValue < 0 ? 0 : linkValue > 127 ? 127 : linkValue;
                    break;
                }
                default:
                    raw = 0;
                    break;
            }
        }

        // All quantities are dyadic rationals for integer raw values, so the table indices below are exact.
        const maxValue = (range - 1.0) / range;
        const norm = raw / range;
        const base = direction === 1 ? 1.0 - 1.0 / range - norm : norm;
        let x = base;
        if (polarity === 1) {
            x = base === maxValue ? base : base * 2.0 - 1.0;
        }

        let value = x;
        if (curveType === ModulatorCurve.Switch) {
            // Unipolar thresholds at 0.5 → {0, 1}; bipolar at 0 → {−1, +1}.
            if (polarity === 1) {
                value = x >= 0.0 ? 1.0 : -1.0;
            } else {
                value = x >= 0.5 ? 1.0 : 0.0;
            }
        } else if (curveType !== ModulatorCurve.Linear) {
            const table = curveType === ModulatorCurve.Concave ? MathTables.concaveCurve : MathTables.convexCurve;
            const scaled = (x >= 0.0 ? x : -x) * 128.0;
            const v = table[scaled >= 127.0 ? 127 : scaled | 0];
            value = x < 0.0 ? -v : v > maxValue ? maxValue : v;
        }
        work[outIndex] = value;
    }

    /**
     * Writes one modulator field-set into `outMerged[w]`, reusing the existing
     * `ResolvedModulator` object if the slot is already allocated, or pushing a
     * new one if the array has not yet grown that far.
     *
     * @param outMerged Target array.
     * @param w         Current write cursor (index of the slot to write).
     * @returns The incremented cursor `w + 1`.
     */
    private static _writeSlot(
        outMerged: Array<ResolvedModulator>,
        w: number,
        srcOper: number,
        destOper: number,
        amount: number,
        amtSrcOper: number,
        transOper: number
    ): number {
        let m: ResolvedModulator;
        if (w < outMerged.length) {
            m = outMerged[w];
        } else {
            m = new ResolvedModulator();
            outMerged.push(m);
        }
        m.srcOper = srcOper;
        m.destOper = destOper;
        m.amount = amount;
        m.amtSrcOper = amtSrcOper;
        m.transOper = transOper;
        return w + 1;
    }
}
