import { readFileSync } from 'node:fs';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { BudgetGateError, type BudgetLimits } from 'src/build/Budget';
import { buildOutput } from 'src/build/BuildBank';
import { LicenceGateError, licenceGate, loadRegister } from 'src/build/Register';
import { DemoManifest } from 'src/manifests/Demo';
import { mixedManifest, options, record, removeDir, tempDir, writeRegister } from 'test/Fixtures';
import { describe, expect, it } from 'vitest';

describe('licence gate', () => {
    it('rejects doubtful and unknown sources, listing each offender', () => {
        const dir = tempDir('licence');
        try {
            const register = loadRegister(writeRegister(dir, [record('ok', 'cleared'), record('meh', 'doubtful')]));
            expect(() => licenceGate(register, new Map([['ok', ['s1']]]))).not.toThrow();
            let error: LicenceGateError | null = null;
            try {
                licenceGate(
                    register,
                    new Map([
                        ['ok', ['s1']],
                        ['meh', ['s2', 's3']],
                        ['gone', ['s4']]
                    ])
                );
            } catch (e) {
                error = e as LicenceGateError;
            }
            expect(error).toBeInstanceOf(LicenceGateError);
            expect(error!.offenders.length).toBe(2);
            expect(error!.offenders[0]).toContain('meh: status doubtful');
            expect(error!.offenders[0]).toContain('s2, s3');
            expect(error!.offenders[1]).toContain('gone: not in register');
        } finally {
            removeDir(dir);
        }
    });

    it('fails a build that uses a doubtful source before anything is written', () => {
        const dir = tempDir('licence-build');
        try {
            const registerPath = writeRegister(dir, [record('meh', 'doubtful')]);
            expect(() => buildOutput(options(mixedManifest('meh'), 'small', dir, registerPath))).toThrow(
                LicenceGateError
            );
        } finally {
            removeDir(dir);
        }
    });
});

describe('budget gate', () => {
    it('fails on overflow with a report naming every exceeded limit', () => {
        const dir = tempDir('budget');
        try {
            const limits: BudgetLimits = {
                sf3Bytes: 1000,
                streams: 0,
                piano: 100,
                tier1: 100,
                drumKit: 100,
                tier2: 100,
                tier3: 100
            };
            const opts = {
                ...options(mixedManifest(), 'small', dir, writeRegister(dir, [])),
                limits,
                fluidSynth: false
            };
            let error: BudgetGateError | null = null;
            try {
                buildOutput(opts);
            } catch (e) {
                error = e as BudgetGateError;
            }
            expect(error).toBeInstanceOf(BudgetGateError);
            const v = error!.report.violations;
            expect(v.some(x => x.startsWith('preset 0:0 Mixed (piano)'))).toBe(true);
            expect(v.some(x => x.startsWith('SF3 size'))).toBe(true);
            expect(v.some(x => x.startsWith('Vorbis streams 1 > 0'))).toBe(true);
            expect(readFileSync(`${dir}/test-small.budget.txt`, 'utf8')).toContain('Gate: FAIL');
        } finally {
            removeDir(dir);
        }
    });
});

describe('SF3 mixed raw/Vorbis layout', () => {
    it('stores the long tone as Vorbis, the single cycle as PCM before it, and loads in alphaSynth and fluidsynth', () => {
        const dir = tempDir('mixed');
        try {
            const r = buildOutput(options(mixedManifest(), 'small', dir, writeRegister(dir, [])));
            const raw = Sf2Reader.parse(new Uint8Array(readFileSync(r.sf3Path)).buffer as ArrayBuffer);
            Sf2Reader.validate(raw);
            expect(raw.versionMajor).toBe(3);
            expect(raw.isSf3).toBe(true);
            const [tone, cycle] = raw.sampleHeaders;
            expect(tone.sampleType).toBe(0x11);
            expect(cycle.sampleType).toBe(0x01);
            expect(cycle.start).toBe(0);
            expect((cycle.end + 46) * 2).toBeLessThanOrEqual(tone.start);
            expect(String.fromCharCode(...raw.smplRaw.subarray(tone.start, tone.start + 4))).toBe('OggS');
            expect(raw.smplRaw.length % 2).toBe(0);
            expect(raw.smplRaw.length - tone.end).toBe(tone.end & 1);
            expect(tone.end - tone.start).toBeLessThan(22050 * 2);
            expect([tone.startLoop, tone.endLoop]).toEqual([0, 0]);
            expect(cycle.endLoop - cycle.startLoop).toBeGreaterThanOrEqual(256);
            expect(r.budget.vorbisSamples).toBe(1);
            expect(r.budget.rawSamples).toBe(1);
            for (const v of r.validation) {
                expect(v.problems).toEqual([]);
                expect(v.fluidSynth.length).toBe(1);
                expect(Number.isFinite(v.alphaSynth[0].rmsDb)).toBe(true);
            }
            const provenance = JSON.parse(readFileSync(r.provenancePath, 'utf8'));
            expect(provenance.samples.map((s: { source: string }) => s.source)).toEqual([
                'alphatab-own-work',
                'alphatab-own-work'
            ]);
        } finally {
            removeDir(dir);
        }
    });
});

describe('demo bank', () => {
    for (const output of ['small', 'medium'] as const) {
        it(`builds ${output}, passes every gate and renders in both engines`, () => {
            const dir = tempDir(`demo-${output}`);
            try {
                const r = buildOutput({
                    ...options(DemoManifest, output, dir, writeRegister(dir, [])),
                    baseName: 'demo'
                });
                expect(r.budget.violations).toEqual([]);
                expect(r.budget.presets.map(p => p.program)).toEqual([80, 81]);
                for (const v of r.validation) {
                    expect(v.problems).toEqual([]);
                    expect(v.alphaSynth.every(p => p.rmsDb > -60)).toBe(true);
                    expect(v.fluidSynth.every(p => p.rmsDb > -60)).toBe(true);
                }
                expect(readFileSync(r.noticePath, 'utf8')).toContain('alphaTab generated waveforms');
            } finally {
                removeDir(dir);
            }
        });
    }
});
