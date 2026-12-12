import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import {
    type BankManifest,
    type InstrumentSpec,
    isGeneratedSample,
    type KeyRange,
    type OutputName,
    type PresetSpec,
    type SampleSpec,
    type ZoneSpecBase
} from 'src/manifest/Model';
import { programTier } from 'src/manifest/Tiers';

/** A manifest with all parts merged and every cross reference checked. */
export interface ResolvedManifest {
    manifest: BankManifest;
    samples: Map<string, SampleSpec>;
    instruments: Map<string, InstrumentSpec>;
    presets: Array<PresetSpec>;
}

export class ManifestError extends Error {
    readonly problems: Array<string>;

    constructor(problems: Array<string>) {
        super(`Manifest invalid:\n  ${problems.join('\n  ')}`);
        this.problems = problems;
    }
}

/** Generators structural to a zone; set through `keyRange`, `velRange`, `instrument` or `sample`. */
const structuralGenerators = new Set<number>([
    GeneratorType.KeyRange,
    GeneratorType.VelRange,
    GeneratorType.Instrument,
    GeneratorType.SampleID
]);

/** SF2 §8.1.2: generators that are only valid at instrument level. */
const instrumentOnlyGenerators = new Set<number>([
    GeneratorType.StartAddrsOffset,
    GeneratorType.EndAddrsOffset,
    GeneratorType.StartloopAddrsOffset,
    GeneratorType.EndloopAddrsOffset,
    GeneratorType.StartAddrsCoarseOffset,
    GeneratorType.EndAddrsCoarseOffset,
    GeneratorType.StartloopAddrsCoarseOffset,
    GeneratorType.EndloopAddrsCoarseOffset,
    GeneratorType.Keynum,
    GeneratorType.Velocity,
    GeneratorType.SampleModes,
    GeneratorType.ExclusiveClass,
    GeneratorType.OverridingRootKey
]);

const unusedGenerators = new Set<number>([14, 18, 19, 20, 42, 49, 55, 59, 60]);

const nameLimit = 19;

/** Merges the manifest's parts and rejects duplicates, dangling references and misplaced generators. */
export function resolveManifest(manifest: BankManifest): ResolvedManifest {
    const problems: Array<string> = [];
    const samples = new Map<string, SampleSpec>();
    const instruments = new Map<string, InstrumentSpec>();
    const presets: Array<PresetSpec> = [];
    const presetKeys = new Set<number>();

    if (manifest.name.length === 0 || manifest.name.length > 255) {
        problems.push('bank name must have 1-255 characters');
    }
    for (const part of manifest.parts) {
        for (const s of part.samples ?? []) {
            if (samples.has(s.id)) {
                problems.push(`duplicate sample id ${s.id}`);
            }
            samples.set(s.id, s);
            checkName(problems, `sample ${s.id}`, s.name);
            if (!isGeneratedSample(s)) {
                checkKey(problems, `sample ${s.id} rootKey`, s.rootKey);
                if (s.fineTune !== undefined && (s.fineTune < -99 || s.fineTune > 99)) {
                    problems.push(`sample ${s.id}: fineTune ${s.fineTune} outside -99..99`);
                }
                if (s.loop !== undefined && !(s.loop.start >= 0 && s.loop.end > s.loop.start)) {
                    problems.push(`sample ${s.id}: loop ${s.loop.start}..${s.loop.end} invalid`);
                }
            } else {
                checkKey(problems, `sample ${s.id} wave.rootKey`, s.wave.rootKey);
                checkKey(problems, `sample ${s.id} wave.maxKey`, s.wave.maxKey);
            }
        }
        for (const inst of part.instruments ?? []) {
            if (instruments.has(inst.id)) {
                problems.push(`duplicate instrument id ${inst.id}`);
            }
            instruments.set(inst.id, inst);
        }
        for (const p of part.presets ?? []) {
            const key = (p.bank << 16) | p.program;
            if (presetKeys.has(key)) {
                problems.push(`duplicate preset ${p.bank}:${p.program}`);
            }
            presetKeys.add(key);
            presets.push(p);
        }
    }

    for (const inst of instruments.values()) {
        const where = `instrument ${inst.id}`;
        checkName(problems, where, inst.name);
        if (inst.zones.length === 0) {
            problems.push(`${where}: no zones`);
        }
        if (inst.global) {
            checkZone(problems, `${where} global zone`, inst.global, true);
        }
        inst.zones.forEach((z, i) => {
            checkZone(problems, `${where} zone ${i}`, z, true);
            if (!samples.has(z.sample)) {
                problems.push(`${where} zone ${i}: unknown sample ${z.sample}`);
            }
        });
    }
    for (const p of presets) {
        const where = `preset ${p.bank}:${p.program} ${p.name}`;
        checkName(problems, where, p.name);
        if (p.bank < 0 || p.bank > 128 || p.program < 0 || p.program > 127) {
            problems.push(`${where}: bank/program out of range`);
        }
        if (p.zones.length === 0) {
            problems.push(`${where}: no zones`);
        }
        if (p.global) {
            checkZone(problems, `${where} global zone`, p.global, false);
        }
        p.zones.forEach((z, i) => {
            checkZone(problems, `${where} zone ${i}`, z, false);
            if (!instruments.has(z.instrument)) {
                problems.push(`${where} zone ${i}: unknown instrument ${z.instrument}`);
            }
        });
    }
    if (presets.length === 0) {
        problems.push('no presets');
    }
    if (problems.length > 0) {
        throw new ManifestError(problems);
    }
    presets.sort((a, b) => a.bank - b.bank || a.program - b.program);
    return { manifest, samples, instruments, presets };
}

/** Tier of a preset: the manifest's value or the GM table. Percussion kits are classed by their own budget. */
export function presetTier(preset: PresetSpec): number {
    return preset.tier ?? programTier(preset.program);
}

/** The resolved manifest without the instruments `output` does not carry. */
export function resolvedForOutput(resolved: ResolvedManifest, output: OutputName): ResolvedManifest {
    const instruments = new Map<string, InstrumentSpec>();
    for (const [id, inst] of resolved.instruments) {
        if (inst.outputs === undefined || inst.outputs.includes(output)) {
            instruments.set(id, inst);
        }
    }
    return { ...resolved, instruments };
}

/** Whether `sample` is part of `output`. */
export function sampleIncluded(sample: SampleSpec, output: OutputName): boolean {
    return sample.outputs?.[output]?.include !== false;
}

function checkName(problems: Array<string>, where: string, name: string): void {
    if (name.length === 0 || name.length > nameLimit || !/^[\x20-\x7e]+$/.test(name)) {
        problems.push(`${where}: name "${name}" must be 1-${nameLimit} printable ASCII characters`);
    }
}

function checkKey(problems: Array<string>, where: string, key: number): void {
    if (!Number.isInteger(key) || key < 0 || key > 127) {
        problems.push(`${where}: ${key} is not a MIDI key`);
    }
}

function checkRange(problems: Array<string>, where: string, range: KeyRange | undefined): void {
    if (range !== undefined) {
        checkKey(problems, where, range[0]);
        checkKey(problems, where, range[1]);
        if (range[0] > range[1]) {
            problems.push(`${where}: ${range[0]} > ${range[1]}`);
        }
    }
}

function checkZone(problems: Array<string>, where: string, zone: ZoneSpecBase, instrumentLevel: boolean): void {
    checkRange(problems, `${where} keyRange`, zone.keyRange);
    checkRange(problems, `${where} velRange`, zone.velRange);
    for (const key of Object.keys(zone.generators ?? {})) {
        const oper = Number(key);
        const amount = zone.generators![oper as GeneratorType]!;
        if (!Number.isInteger(oper) || oper < 0 || oper >= GeneratorType.COUNT || unusedGenerators.has(oper)) {
            problems.push(`${where}: generator ${key} is not an SF2 2.04 generator`);
        } else if (structuralGenerators.has(oper)) {
            problems.push(`${where}: generator ${GeneratorType[oper]} is set through the zone fields`);
        } else if (!instrumentLevel && instrumentOnlyGenerators.has(oper)) {
            problems.push(`${where}: generator ${GeneratorType[oper]} is instrument-level only (SF2 §8.1.2)`);
        }
        if (!Number.isInteger(amount) || amount < -32768 || amount > 32767) {
            problems.push(`${where}: generator ${GeneratorType[oper]} amount ${amount} is not a 16-bit integer`);
        }
    }
    for (const m of zone.modulators ?? []) {
        if (!Number.isInteger(m.amount) || m.amount < -32768 || m.amount > 32767) {
            problems.push(`${where}: modulator amount ${m.amount} is not a 16-bit integer`);
        }
    }
}
