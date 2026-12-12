import { type OutputName, type PresetSpec, Tier } from 'src/manifest/Model';
import { presetTier } from 'src/manifest/Resolve';
import { PercussionBank } from 'src/manifest/Tiers';
import type { BuiltBank } from 'src/sf2/BankBuilder';

const MB = 1_000_000;

/** Agreed limits of one output; byte sizes in decimal megabytes. */
export interface BudgetLimits {
    sf3Bytes: number;
    streams: number;
    piano: number;
    tier1: number;
    drumKit: number;
    tier2: number;
    tier3: number;
}

export const Budgets: Readonly<Record<OutputName, Readonly<BudgetLimits>>> = {
    small: {
        sf3Bytes: 4.8 * MB,
        streams: 400,
        piano: 2 * MB,
        tier1: 0.8 * MB,
        drumKit: 7 * MB,
        tier2: 0.3 * MB,
        tier3: 0.15 * MB
    },
    medium: {
        sf3Bytes: 50 * MB,
        streams: 2000,
        piano: 40 * MB,
        tier1: 10 * MB,
        drumKit: 26 * MB,
        tier2: 2.5 * MB,
        tier3: 1 * MB
    }
};

export type BudgetClass = 'piano' | 'tier1' | 'drumKit' | 'tier2' | 'tier3';

export interface PresetBudget {
    bank: number;
    program: number;
    name: string;
    budgetClass: BudgetClass;
    /** PCM alphaSynth holds for the preset: Σ (frames + 4) × 2 over the samples it can play. */
    decodedBytes: number;
    limit: number;
    samples: number;
    streams: number;
}

export interface BudgetReport {
    output: OutputName;
    limits: BudgetLimits;
    sf3Bytes: number;
    sf2Bytes: number;
    streams: number;
    rawSamples: number;
    vorbisSamples: number;
    presets: Array<PresetBudget>;
    droppedPresets: Array<string>;
    violations: Array<string>;
}

export class BudgetGateError extends Error {
    readonly report: BudgetReport;

    constructor(report: BudgetReport) {
        super(`Budget gate failed for ${report.output}:\n  ${report.violations.join('\n  ')}`);
        this.report = report;
    }
}

export function budgetClass(preset: PresetSpec): BudgetClass {
    if (preset.bank === PercussionBank) {
        return 'drumKit';
    }
    if (preset.program === 0) {
        return 'piano';
    }
    switch (presetTier(preset)) {
        case Tier.Tier1:
            return 'tier1';
        case Tier.Tier2:
            return 'tier2';
        default:
            return 'tier3';
    }
}

/** Decoded bytes of one sample header as alphaSynth allocates them (`DecodedSampleData` adds 4 frames). */
export function decodedBytes(frames: number): number {
    return (frames + 4) * 2;
}

/** Measures the SF3 of `output` against its limits; `violations` lists every exceeded limit. */
export function measureBudget(
    output: OutputName,
    built: BuiltBank,
    sf3Bytes: number,
    sf2Bytes: number,
    limits: BudgetLimits = Budgets[output]
): BudgetReport {
    const violations: Array<string> = [];
    const streams = built.headers.filter(h => h.compressed).length;
    const presets: Array<PresetBudget> = [];
    for (const [preset, shdrs] of built.presetSamples) {
        const cls = budgetClass(preset);
        let bytes = 0;
        let presetStreams = 0;
        for (const i of shdrs) {
            bytes += decodedBytes(built.headers[i].frames);
            if (built.headers[i].compressed) {
                presetStreams++;
            }
        }
        const entry: PresetBudget = {
            bank: preset.bank,
            program: preset.program,
            name: preset.name,
            budgetClass: cls,
            decodedBytes: bytes,
            limit: limits[cls],
            samples: shdrs.size,
            streams: presetStreams
        };
        presets.push(entry);
        if (bytes > entry.limit) {
            violations.push(
                `preset ${preset.bank}:${preset.program} ${preset.name} (${cls}): decoded ${bytes} B > ${entry.limit} B`
            );
        }
    }
    if (sf3Bytes > limits.sf3Bytes) {
        violations.push(`SF3 size ${sf3Bytes} B > ${limits.sf3Bytes} B`);
    }
    if (streams > limits.streams) {
        violations.push(`Vorbis streams ${streams} > ${limits.streams}`);
    }
    return {
        output,
        limits: { ...limits },
        sf3Bytes,
        sf2Bytes,
        streams,
        rawSamples: built.headers.length - streams,
        vorbisSamples: streams,
        presets,
        droppedPresets: built.droppedPresets.map(p => `${p.bank}:${p.program} ${p.name}`),
        violations
    };
}

/** @throws BudgetGateError when the report has violations. */
export function budgetGate(report: BudgetReport): void {
    if (report.violations.length > 0) {
        throw new BudgetGateError(report);
    }
}
