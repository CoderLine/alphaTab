import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { evaluate } from '../check-budgets.mjs';
import { validate } from '../schema/validate.mjs';
import { type BenchConfig, measureScene, percentile, renderRun, type SceneResult } from '../src/node/measure';
import { buildMatrix, LoadedBank, loadSong, type PolyScene, Prng, type SongScene } from '../src/node/scenes';

const PKG = resolve(__dirname, '..');
const SCHEMA = JSON.parse(readFileSync(join(PKG, 'schema/rtf.schema.json'), 'utf8'));
const BUDGETS = JSON.parse(readFileSync(join(PKG, 'budgets.json'), 'utf8'));

const CFG: BenchConfig = {
    sampleRate: 48000,
    blockFrames: 128,
    runs: 2,
    warmupRuns: 0,
    measureSeconds: 0.1,
    settleSeconds: 0.05,
    songSeconds: 0.2,
    seed: 0x5eed
};

function poly(voices: number): PolyScene {
    return {
        family: 'poly',
        id: `poly-n${voices}-sf3-fx-linear`,
        bank: 'sf3',
        voices,
        effects: true,
        interpolation: 'linear'
    };
}

function resultDoc(scenes: SceneResult[]): Record<string, unknown> {
    return {
        schemaVersion: 1,
        provisional: true,
        mode: 'quick',
        createdAt: '2026-10-11T00:00:00.000Z',
        wallSeconds: 1,
        command: 'test',
        config: { ...CFG, blockBudgetMs: 2.6667 },
        environment: {
            hostname: 'test',
            cpuModel: 'cpu',
            cpuCount: 1,
            platform: 'linux',
            arch: 'x64',
            nodeVersion: 'v0',
            v8Version: '0',
            totalMemBytes: 1,
            loadAvg: [0, 0, 0],
            gitSha: null,
            gitDirtySrc: null,
            cpuGovernor: null,
            platformProfile: null,
            gcExposed: false
        },
        bankLoads: [{ bank: 'sf3', loadMs: 1, decodeMs: 0, decodedPresets: 0 }],
        scenes,
        skipped: []
    };
}

function fakeScene(id: string, voices: number, rtf: number, p99: number): SceneResult {
    const s = { min: 0.1, median: 0.2, mean: 0.2, p95: 0.3, p99, max: 1 };
    return {
        id,
        family: 'poly',
        bank: 'sf3',
        voices,
        song: null,
        effects: true,
        interpolation: 'linear',
        runs: 1,
        audioSecondsPerRun: 1,
        blocksPerRun: 375,
        rtf: { median: rtf, min: rtf, max: rtf, perRun: [rtf] },
        blockMs: s,
        blocksOverBudget: 0,
        activeVoices: { min: voices, mean: voices, max: voices },
        noteOnsPerRun: 0,
        outputChecksum: 0
    };
}

describe('percentile (nearest rank)', () => {
    it('matches hand-computed ranks', () => {
        const ten = Float64Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        expect(percentile(ten, 10)).toBe(1);
        expect(percentile(ten, 50)).toBe(5);
        expect(percentile(ten, 51)).toBe(6);
        expect(percentile(ten, 95)).toBe(10);
        const hundred = Float64Array.from({ length: 100 }, (_, i) => i + 1);
        expect(percentile(hundred, 95)).toBe(95);
        expect(percentile(hundred, 99)).toBe(99);
        expect(percentile(hundred, 100)).toBe(100);
    });
});

describe('Prng', () => {
    it('is deterministic per seed and roughly uniform', () => {
        const a = new Prng(42);
        const b = new Prng(42);
        const c = new Prng(43);
        let sum = 0;
        let differs = false;
        for (let i = 0; i < 10000; i++) {
            const x = a.next();
            expect(x).toBe(b.next());
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x).toBeLessThan(1);
            differs ||= x !== c.next();
            sum += x;
        }
        expect(differs).toBe(true);
        expect(sum / 10000).toBeCloseTo(0.5, 1);
    });
});

describe('scene matrix', () => {
    it('quick mode covers every budgeted voice count', () => {
        const { scenes } = buildMatrix({ quick: true });
        const voices = scenes.filter(s => s.family === 'poly').map(s => (s as PolyScene).voices);
        expect(voices).toEqual([16, 32, 64, 128, 256]);
        expect(scenes.some(s => s.family === 'song')).toBe(true);
    });

    it('full mode spans effects x voices x interpolation, plus songs', () => {
        const { scenes, skipped } = buildMatrix({ quick: false });
        expect(scenes.filter(s => s.family === 'poly')).toHaveLength(20);
        expect(scenes.filter(s => s.family === 'song')).toHaveLength(3);
        expect(skipped).toHaveLength(0);
        expect(scenes.filter(s => s.interpolation === 'cubic')).toHaveLength(10);
    });
});

describe('scene rendering (FluidR3Mono_GM.sf3)', () => {
    let bank: LoadedBank;
    beforeAll(() => {
        bank = new LoadedBank(CFG.sampleRate);
    });
    afterAll(() => {
        bank.synth.destroy();
    });

    it('poly scenes are deterministic and hold the voice target', () => {
        const ctx = { bank, midi: null };
        const a = renderRun(poly(32), ctx, CFG, 0.2);
        const b = renderRun(poly(32), ctx, CFG, 0.2);
        expect(a.checksum).not.toBe(0);
        expect(b.checksum).toBe(a.checksum);
        expect(Array.from(b.voices)).toEqual(Array.from(a.voices));
        // Top-up stops once the target is reached; one note-on may add a few layered voices.
        expect(Math.min(...a.voices)).toBeGreaterThanOrEqual(32);
        expect(Math.max(...a.voices)).toBeLessThanOrEqual(36);
    });

    it('measureScene output validates against the result schema', () => {
        const song: SongScene = {
            family: 'song',
            id: 'song-sf-spec-test-sf3-fx-linear',
            bank: 'sf3',
            song: 'sf-spec-test',
            effects: true,
            interpolation: 'linear'
        };
        const r1 = measureScene(poly(16), { bank, midi: null }, CFG);
        const r2 = measureScene(song, { bank, midi: loadSong('sf-spec-test') }, CFG);
        expect(r1.blocksPerRun).toBe(Math.ceil((0.1 * 48000) / 128));
        expect(r1.rtf.perRun).toHaveLength(2);
        expect(r2.song).toBe('sf_spec_test.mid');
        expect(validate(SCHEMA, resultDoc([r1, r2]))).toEqual([]);
    });
});

describe('schema validator', () => {
    it('rejects missing, mistyped and unexpected fields', () => {
        const ok = resultDoc([fakeScene('a', 64, 0.01, 0.1)]);
        expect(validate(SCHEMA, ok)).toEqual([]);
        const missing = { ...ok };
        delete missing.environment;
        expect(validate(SCHEMA, missing).join()).toContain("missing required 'environment'");
        expect(validate(SCHEMA, { ...ok, mode: 'fast' }).join()).toContain('not in');
        expect(validate(SCHEMA, { ...ok, extra: 1 }).join()).toContain("unexpected property 'extra'");
        const badScene = { ...fakeScene('a', 64, 0.01, 0.1), rtf: { median: -1, min: 0, max: 0, perRun: [0] } };
        expect(validate(SCHEMA, resultDoc([badScene])).join()).toContain('< minimum');
    });
});

describe('budgets', () => {
    const TEST_BUDGETS = {
        budgets: [
            { id: 'rtf-64', match: { family: 'poly', voices: 64 }, metric: 'rtf.median', max: 0.05 },
            { id: 'rtf-256', match: { family: 'poly', voices: 256 }, metric: 'rtf.median', max: 0.15 },
            { id: 'p99-64', match: { family: 'poly', voices: 64 }, metric: 'blockMs.p99', max: 0.9333 }
        ]
    };

    it('evaluate counts misses per matching scene and flags unmatched budgets', () => {
        const pass = evaluate(resultDoc([fakeScene('a', 64, 0.04, 0.9), fakeScene('b', 256, 0.149, 1)]), TEST_BUDGETS);
        expect(pass.misses).toBe(0);
        expect(pass.unmatched).toEqual([]);
        const fail = evaluate(resultDoc([fakeScene('a', 64, 0.051, 0.94), fakeScene('b', 256, 0.2, 1)]), TEST_BUDGETS);
        expect(fail.misses).toBe(3);
        const partial = evaluate(resultDoc([fakeScene('a', 64, 0.01, 0.1)]), TEST_BUDGETS);
        expect(partial.unmatched).toEqual(['rtf-256']);
    });

    it('every budget in budgets.json matches a scene in quick and full mode', () => {
        for (const quick of [true, false]) {
            const { scenes } = buildMatrix({ quick });
            for (const b of BUDGETS.budgets as { id: string; match: Record<string, unknown> }[]) {
                const hit = scenes.some(s =>
                    Object.entries(b.match).every(([k, v]) => (s as unknown as Record<string, unknown>)[k] === v)
                );
                expect(hit, `${b.id} (quick=${quick})`).toBe(true);
            }
        }
    });

    it('check-budgets.mjs exit codes', () => {
        const dir = mkdtempSync(join(tmpdir(), 'rtf-budgets-'));
        try {
            const budgetsFile = join(dir, 'budgets.json');
            writeFileSync(budgetsFile, JSON.stringify(TEST_BUDGETS));
            const run = (doc: Record<string, unknown>, ...flags: string[]): number => {
                const file = join(dir, 'r.json');
                writeFileSync(file, JSON.stringify(doc));
                return (
                    spawnSync(process.execPath, [
                        join(PKG, 'check-budgets.mjs'),
                        '--budgets',
                        budgetsFile,
                        ...flags,
                        file
                    ]).status ?? -1
                );
            };
            const good = resultDoc([fakeScene('a', 64, 0.04, 0.9), fakeScene('b', 256, 0.1, 1)]);
            const slow = resultDoc([fakeScene('a', 64, 0.3, 1.1), fakeScene('b', 256, 1.2, 4)]);
            expect(run(good)).toBe(0);
            expect(run(slow)).toBe(1);
            expect(run(slow, '--schema-only')).toBe(0);
            expect(run({ ...good, scenes: [] }, '--schema-only')).toBe(1);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
