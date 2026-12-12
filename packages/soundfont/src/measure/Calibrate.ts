import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import type { BankManifest, OutputName } from 'src/manifest/Model';
import { resolveManifest } from 'src/manifest/Resolve';
import { PercussionBank } from 'src/manifest/Tiers';
import type { LoudnessEntry } from 'src/measure/Loudness';

/** alphaSynth and FluidSynth apply `InitialAttenuation` × 0.4 (EMU8000 convention): 25 cB of generator per dB. */
export const AttenuationScale: number = 0.4;

/**
 * Bank-wide offset of the loudness target: every program and drum key targets the reference bank
 * (GeneralUser GS) minus this many dB. It is the smallest offset, capped at 6 dB, at which every
 * pilot program and drum key reaches its target from a single zone with `InitialAttenuation` ≥ 0 and
 * a true peak at least 2 dB below full scale. The relations between programs stay those of the reference.
 */
export const ReferenceOffsetDb: number = 6;

export interface CalibrationOptions {
    /** Accepted |delta| to the reference in LU. Default 1. */
    toleranceLu?: number;
    /** Minimum distance of the true peak below 0 dBTP after the change. Default 2. */
    headroomDb?: number;
    /** The output the measured bank was built for; instruments of other outputs are ignored. Default: all. */
    output?: OutputName;
}

/** Where one preset's `InitialAttenuation` is authored and what changing it by `changeCb` gives. */
export interface AttenuationSuggestion {
    kind: 'program' | 'drum';
    /** Program number, or drum key of kit 128:0 for `drum`. */
    program: number;
    name: string;
    deltaLu: number;
    truePeak: number;
    /** Lowest and highest effective generator value over the preset's zones (preset + instrument level). */
    current: [number, number];
    /** Generator change that moves the measured loudness onto the reference. */
    changeCb: number;
    withinTolerance: boolean;
    predictedTruePeak: number;
    /** Instrument-level places to edit: `<instrument> global` or `<instrument> zone <i>`, with their current value. */
    targets: Array<{ where: string; value: number }>;
    warnings: Array<string>;
}

/**
 * Suggests per melodic preset and per drum key of kit 128:0 of `manifest` the `InitialAttenuation`
 * change that brings the measured loudness onto its target (`LoudnessEntry.deltaLu`). Entries without
 * a target or without a preset in the manifest are skipped; a drum key only counts the zones that
 * play it. The manifest stays the source of truth; nothing is written.
 */
export function suggestAttenuation(
    manifest: BankManifest,
    measured: Array<LoudnessEntry>,
    options: CalibrationOptions = {}
): Array<AttenuationSuggestion> {
    const tolerance = options.toleranceLu ?? 1;
    const headroom = options.headroomDb ?? 2;
    const resolved = resolveManifest(manifest);
    const result: Array<AttenuationSuggestion> = [];
    for (const m of measured) {
        if (m.deltaLu === undefined) {
            continue;
        }
        const drum = m.kind === 'drum';
        const preset = resolved.presets.find(p =>
            drum ? p.bank === PercussionBank && p.program === 0 : p.bank === 0 && p.program === m.n
        );
        if (preset === undefined) {
            continue;
        }
        const plays = (range: [number, number] | undefined): boolean =>
            !drum || range === undefined || (range[0] <= m.n && m.n <= range[1]);
        const presetGlobal = preset.global?.generators?.[GeneratorType.InitialAttenuation] ?? 0;
        const values: Array<number> = [];
        const targets: Array<{ where: string; value: number }> = [];
        for (const pz of preset.zones) {
            if (!plays(pz.keyRange)) {
                continue;
            }
            const presetValue = presetGlobal + (pz.generators?.[GeneratorType.InitialAttenuation] ?? 0);
            const inst = resolved.instruments.get(pz.instrument)!;
            if (options.output !== undefined && inst.outputs !== undefined && !inst.outputs.includes(options.output)) {
                continue;
            }
            const instGlobal = inst.global?.generators?.[GeneratorType.InitialAttenuation];
            if (instGlobal !== undefined) {
                targets.push({ where: `${inst.id} global`, value: instGlobal });
            }
            inst.zones.forEach((z, i) => {
                if (!plays(z.keyRange)) {
                    return;
                }
                const local = z.generators?.[GeneratorType.InitialAttenuation];
                if (local !== undefined) {
                    targets.push({ where: `${inst.id} zone ${i}`, value: local });
                }
                values.push(presetValue + (local ?? instGlobal ?? 0));
            });
        }
        if (values.length === 0) {
            continue;
        }
        const changeCb = Math.round((m.deltaLu * 10) / AttenuationScale);
        const predictedTruePeak = Number((m.truePeak - m.deltaLu).toFixed(1));
        const current: [number, number] = [Math.min(...values), Math.max(...values)];
        const warnings: Array<string> = [];
        if (current[0] + changeCb < 0) {
            warnings.push(
                `needs ${-(current[0] + changeCb)} cB below 0; raise the sample level instead (attenuation is clamped at 0)`
            );
        }
        if (predictedTruePeak > -headroom) {
            warnings.push(`true peak ${predictedTruePeak} dBTP leaves less than ${headroom} dB headroom`);
        }
        result.push({
            kind: m.kind,
            program: m.n,
            name: preset.name,
            deltaLu: m.deltaLu,
            truePeak: m.truePeak,
            current,
            changeCb,
            withinTolerance: Math.abs(m.deltaLu) <= tolerance,
            predictedTruePeak,
            targets: [...new Map(targets.map(t => [t.where, t])).values()],
            warnings
        });
    }
    return result.sort((a, b) => (a.kind === b.kind ? a.program - b.program : a.kind === 'program' ? -1 : 1));
}

/** One line per suggestion, as the calibrate command prints it. */
export function formatSuggestions(suggestions: Array<AttenuationSuggestion>, toleranceLu: number = 1): string {
    const lines = [`prog name                 delta   status  change   attenuation      true peak after  edit`];
    for (const s of suggestions) {
        const range = s.current[0] === s.current[1] ? `${s.current[0]}` : `${s.current[0]}..${s.current[1]}`;
        const next =
            s.current[0] === s.current[1]
                ? `${s.current[0] + s.changeCb}`
                : `${s.current[0] + s.changeCb}..${s.current[1] + s.changeCb}`;
        const edit = s.targets.map(t => `${t.where} ${t.value} -> ${t.value + s.changeCb}`).join('; ');
        lines.push(
            `${(s.kind === 'drum' ? `k${s.program}` : String(s.program)).padEnd(4)} ${s.name.padEnd(20)} ${(s.deltaLu > 0 ? '+' : '') + s.deltaLu.toFixed(1)}`.padEnd(
                34
            ) +
                `${s.withinTolerance ? 'ok' : 'adjust'}`.padEnd(8) +
                `${(s.changeCb > 0 ? '+' : '') + s.changeCb} cB`.padEnd(9) +
                `${range} -> ${next}`.padEnd(17) +
                `${s.predictedTruePeak.toFixed(1)} dBTP`.padEnd(17) +
                (edit || 'no InitialAttenuation authored; add it at instrument level')
        );
        for (const w of s.warnings) {
            lines.push(`     warning: ${w}`);
        }
    }
    lines.push(
        '',
        `Target: reference − ${ReferenceOffsetDb} dB; tolerance ±${toleranceLu} LU; ${1 / (AttenuationScale / 10)} cB of InitialAttenuation = 1 dB.`
    );
    return `${lines.join('\n')}\n`;
}
