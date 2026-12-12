import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { type BudgetLimits, type BudgetReport, Budgets, budgetGate, measureBudget } from 'src/build/Budget';
import { BuildCache } from 'src/build/Ffmpeg';
import { licenceGate, loadRegister, type SourceRegister, snapshotPath } from 'src/build/Register';
import { decideStorage, type RenderedSample, renderSample } from 'src/build/Render';
import {
    ValidationError,
    type ValidationReport,
    validateWithAlphaSynth,
    validateWithFluidSynth
} from 'src/build/Validate';
import type { BankManifest, OutputName, SampleSpec } from 'src/manifest/Model';
import { type ResolvedManifest, resolvedForOutput, resolveManifest, sampleIncluded } from 'src/manifest/Resolve';
import { type BuiltBank, buildBank, type PooledSample } from 'src/sf2/BankBuilder';
import { type Sf2Info, writeSf2 } from 'src/sf2/Sf2Writer';

export interface BuildOptions {
    manifest: BankManifest;
    output: OutputName;
    outDir: string;
    /** Base directory of `FileSampleSpec.file` paths. */
    mastersRoot: string;
    registerPath: string;
    cacheDir: string;
    /** File name stem of the written banks. */
    baseName: string;
    /** Overrides the agreed limits (tests). */
    limits?: BudgetLimits;
    /** Run the fluidsynth load/render check (default true). */
    fluidSynth?: boolean;
}

export interface BuildResult {
    sf2Path: string;
    sf3Path: string;
    noticePath: string;
    provenancePath: string;
    budgetReportPath: string;
    budget: BudgetReport;
    validation: Array<ValidationReport>;
}

const Software = 'alphaTab soundfont build 1.10';
const Copyright = 'CC0-1.0 (public domain dedication). Source credits: see ICMT and NOTICE.';

/**
 * Builds one output from the manifests: resolve, licence gate, render samples, choose raw or Vorbis
 * storage per sample, write SF2 and SF3, budget gate, validate with alphaSynth and fluidsynth, and emit
 * NOTICE, provenance and budget report.
 *
 * @throws ManifestError, LicenceGateError, BudgetGateError or ValidationError naming every problem.
 */
export function buildOutput(options: BuildOptions): BuildResult {
    const resolved = resolvedForOutput(resolveManifest(options.manifest), options.output);
    const specs = reachableSamples(resolved, options.output);
    const register = loadRegister(options.registerPath);
    const uses = new Map<string, Array<string>>();
    for (const s of specs) {
        uses.set(s.source, [...(uses.get(s.source) ?? []), s.id]);
    }
    licenceGate(register, uses);

    const cache = new BuildCache(options.cacheDir);
    const defaults = options.manifest.outputs[options.output];
    const rendered = new Map<string, RenderedSample>();
    for (const s of specs) {
        const r = renderSample(s, options.output, defaults, options.mastersRoot, cache);
        decideStorage(r, cache);
        rendered.set(s.id, r);
    }
    const pooled = new Map<string, PooledSample>();
    for (const [id, r] of rendered) {
        pooled.set(id, r.sample);
    }

    const sf2Bank = buildBank(resolved, pooled, false);
    const sf3Bank = buildBank(resolved, pooled, true);
    const comment = icmt(options.manifest, register, uses);
    const sf2 = writeSf2({ info: info(options.manifest, 2, 4, comment), smpl: sf2Bank.smpl, hydra: sf2Bank.hydra });
    const sf3 = writeSf2({ info: info(options.manifest, 3, 0, comment), smpl: sf3Bank.smpl, hydra: sf3Bank.hydra });

    mkdirSync(options.outDir, { recursive: true });
    const stem = join(options.outDir, `${options.baseName}-${options.output}`);
    const sf2Path = `${stem}.sf2`;
    const sf3Path = `${stem}.sf3`;
    writeFileSync(sf2Path, sf2);
    writeFileSync(sf3Path, sf3);

    const budget = measureBudget(
        options.output,
        sf3Bank,
        sf3.length,
        sf2.length,
        options.limits ?? Budgets[options.output]
    );
    const budgetReportPath = `${stem}.budget.json`;
    writeFileSync(budgetReportPath, `${JSON.stringify(budget, null, 1)}\n`);
    writeFileSync(`${stem}.budget.txt`, formatBudget(budget));
    budgetGate(budget);

    const validation: Array<ValidationReport> = [];
    for (const [path, bytes, bank] of [
        [sf2Path, sf2, sf2Bank],
        [sf3Path, sf3, sf3Bank]
    ] as Array<[string, Uint8Array, BuiltBank]>) {
        const report: ValidationReport = { file: path, alphaSynth: [], fluidSynth: [], problems: [] };
        validateWithAlphaSynth(bytes, bank.headers, report);
        if (options.fluidSynth !== false) {
            const presets = [...bank.presetSamples.keys()].map(p => ({ bank: p.bank, program: p.program }));
            validateWithFluidSynth(path, presets, `${path}.fluidcheck`, report);
        }
        validation.push(report);
        if (report.problems.length > 0) {
            throw new ValidationError(report);
        }
    }

    const noticePath = `${stem}.NOTICE`;
    writeFileSync(noticePath, notice(options.manifest, register, uses));
    const provenancePath = `${stem}.provenance.json`;
    writeFileSync(provenancePath, `${JSON.stringify(provenance(rendered, sf3Bank, register, options), null, 1)}\n`);

    return { sf2Path, sf3Path, noticePath, provenancePath, budgetReportPath, budget, validation };
}

/** Samples of `output` that some preset can reach, in manifest order. */
function reachableSamples(resolved: ResolvedManifest, output: OutputName): Array<SampleSpec> {
    const used = new Set<string>();
    for (const p of resolved.presets) {
        for (const z of p.zones) {
            for (const iz of resolved.instruments.get(z.instrument)?.zones ?? []) {
                used.add(iz.sample);
            }
        }
    }
    return [...resolved.samples.values()].filter(s => used.has(s.id) && sampleIncluded(s, output));
}

function ascii(s: string): string {
    return (
        s
            .normalize('NFKD')
            .replace(/[̀-ͯ]/g, '')
            // biome-ignore lint/suspicious/noControlCharactersInRegex: keep printable ASCII and line breaks only
            .replace(/[^\x0a\x0d\x20-\x7e]/g, '?')
    );
}

function info(manifest: BankManifest, major: number, minor: number, comment: string): Sf2Info {
    return {
        versionMajor: major,
        versionMinor: minor,
        engine: 'EMU8000',
        name: ascii(manifest.name),
        copyright: Copyright,
        comment,
        software: `${Software}:${Software}`
    };
}

function icmt(manifest: BankManifest, register: SourceRegister, uses: Map<string, Array<string>>): string {
    const lines: Array<string> = [];
    if (manifest.comment) {
        lines.push(manifest.comment, '');
    }
    lines.push('Sample sources:');
    for (const [id, samples] of uses) {
        const r = register.records.get(id)!;
        lines.push(`- ${r.name} - ${r.rights_holder} (${r.license}), ${r.url} [${samples.length} samples]`);
    }
    return ascii(lines.join('\n')).slice(0, 65534);
}

function notice(manifest: BankManifest, register: SourceRegister, uses: Map<string, Array<string>>): string {
    const lines: Array<string> = [
        manifest.name,
        '',
        'This sound bank is dedicated to the public domain under CC0-1.0:',
        'https://creativecommons.org/publicdomain/zero/1.0/legalcode',
        '',
        'It is built only from sources whose rights holders released them for this use.',
        'Credits (not required by the licences, given with thanks):',
        ''
    ];
    for (const [id, samples] of uses) {
        const r = register.records.get(id)!;
        lines.push(
            `${r.name}`,
            `  Rights holder: ${r.rights_holder}`,
            `  Licence: ${r.license} (${r.license_url})`,
            `  Source: ${r.url}`,
            `  Samples: ${samples.length}`,
            ''
        );
    }
    return `${lines.join('\n')}`;
}

function provenance(
    rendered: Map<string, RenderedSample>,
    bank: BuiltBank,
    register: SourceRegister,
    options: BuildOptions
): unknown {
    const samples: Array<unknown> = [];
    for (const r of rendered.values()) {
        const src = register.records.get(r.spec.source)!;
        const shdrs = bank.headers
            .map((h, i) => ({ h, i }))
            .filter(x => x.h.sampleId === r.spec.id)
            .map(x => ({ shdr: x.i, channel: x.h.channel, frames: x.h.frames, compressed: x.h.compressed }));
        samples.push({
            id: r.spec.id,
            name: r.spec.name,
            source: src.id,
            license: src.license,
            licenseUrl: src.license_url,
            licenseSnapshot: snapshotPath(register, src.id),
            master: r.masterPath === null ? 'generated' : relative(options.mastersRoot, r.masterPath),
            masterSha256: r.masterSha256,
            sampleRate: r.sample.sampleRate,
            quality: r.quality,
            shdr: shdrs
        });
    }
    return { bank: options.manifest.name, output: options.output, register: register.path, samples };
}

/** Human-readable budget report. */
export function formatBudget(report: BudgetReport): string {
    const mb = (b: number): string => `${(b / 1_000_000).toFixed(3)} MB`;
    const lines: Array<string> = [
        `Budget report: ${report.output}`,
        `SF3 ${mb(report.sf3Bytes)} (limit ${mb(report.limits.sf3Bytes)}), SF2 ${mb(report.sf2Bytes)}`,
        `Vorbis streams ${report.streams} (limit ${report.limits.streams}); samples raw ${report.rawSamples}, vorbis ${report.vorbisSamples}`,
        '',
        'bank:prog  class    decoded        limit          samples streams  name'
    ];
    for (const p of report.presets) {
        lines.push(
            `${`${p.bank}:${p.program}`.padEnd(10)} ${p.budgetClass.padEnd(8)} ${mb(p.decodedBytes).padEnd(14)} ${mb(p.limit).padEnd(14)} ${String(p.samples).padEnd(7)} ${String(p.streams).padEnd(8)} ${p.name}`
        );
    }
    if (report.droppedPresets.length > 0) {
        lines.push('', `Dropped (no samples in this output): ${report.droppedPresets.join(', ')}`);
    }
    lines.push('', report.violations.length === 0 ? 'Gate: pass' : `Gate: FAIL\n  ${report.violations.join('\n  ')}`);
    return `${lines.join('\n')}\n`;
}
