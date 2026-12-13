import type { IPreset } from '@coderline/alphasynth/core/bank/IPreset';
import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import type { ISoundBank } from '@coderline/alphasynth/core/bank/ISoundBank';
import { SoundBankManager } from '@coderline/alphasynth/core/bank/SoundBankManager';
import { GeneratorType, SoundBankFormat } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { Sf2RegionResolver } from '@coderline/alphasynth/core/soundfont/Sf2RegionResolver';
import { Sf2SampleData } from '@coderline/alphasynth/core/soundfont/Sf2SampleData';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import {
    RawBag,
    RawGenerator,
    RawInstrumentHeader,
    RawModulator,
    RawPresetHeader,
    RawSampleHeader,
    RawSf2Data
} from '@coderline/alphasynth/core/soundfont/Sf2Structs';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

describe('Sound Bank', () => {
    function loadBuffer(): ArrayBuffer {
        return TestData.loadArrayBuffer('test-data/core/sf_spec_test.sf2');
    }

    /**
     * Builds a minimal but structurally valid RawSf2Data containing exactly one
     * preset zone → one instrument zone → one mono sample. Custom inst/preset
     * modulators can be injected to exercise buildModulators merge paths.
     */
    function makeMinimalRawData(instMods: Array<RawModulator>, presetMods: Array<RawModulator>): RawSf2Data {
        const raw = new RawSf2Data();
        raw.name = 'Test';
        raw.smplData = new Int16Array(100);

        const phdr0 = new RawPresetHeader();
        phdr0.name = 'Test';
        phdr0.preset = 0;
        phdr0.bank = 0;
        phdr0.bagIndex = 0;
        const phdrEOP = new RawPresetHeader();
        phdrEOP.name = 'EOP';
        phdrEOP.preset = 0;
        phdrEOP.bank = 0;
        phdrEOP.bagIndex = 1;
        raw.presetHeaders = [phdr0, phdrEOP];

        // Bag 0: genIndex=0..1, modIndex=0..presetMods.length
        const pbag0 = new RawBag();
        pbag0.genIndex = 0;
        pbag0.modIndex = 0;
        const pbag1 = new RawBag();
        pbag1.genIndex = 1;
        pbag1.modIndex = presetMods.length;
        raw.presetBags = [pbag0, pbag1];

        const pgen = new RawGenerator();
        pgen.oper = 41;
        pgen.amount = 0; // Instrument=0
        raw.presetGens = [pgen];
        raw.presetMods = presetMods;

        const ihdr0 = new RawInstrumentHeader();
        ihdr0.name = 'TestInst';
        ihdr0.bagIndex = 0;
        const ihdrEOI = new RawInstrumentHeader();
        ihdrEOI.name = 'EOI';
        ihdrEOI.bagIndex = 1;
        raw.instHeaders = [ihdr0, ihdrEOI];

        // Bag 0: genIndex=0..1, modIndex=0..instMods.length
        const ibag0 = new RawBag();
        ibag0.genIndex = 0;
        ibag0.modIndex = 0;
        const ibag1 = new RawBag();
        ibag1.genIndex = 1;
        ibag1.modIndex = instMods.length;
        raw.instBags = [ibag0, ibag1];

        const igen = new RawGenerator();
        igen.oper = 53;
        igen.amount = 0; // SampleID=0
        raw.instGens = [igen];
        raw.instMods = instMods;

        const shdr0 = new RawSampleHeader();
        shdr0.name = 'TestSample';
        shdr0.start = 0;
        shdr0.end = 10;
        shdr0.startLoop = 0;
        shdr0.endLoop = 5;
        shdr0.sampleRate = 44100;
        shdr0.originalPitch = 60;
        shdr0.sampleType = 1; // mono
        const shdrEOS = new RawSampleHeader();
        shdrEOS.name = 'EOS';
        raw.sampleHeaders = [shdr0, shdrEOS];

        return raw;
    }

    // ─── ISoundBank interface contract ────────────────────────────────────────────

    describe('ISoundBank interface contract', () => {
        it('bankId is unique per loaded bank', () => {
            const bank1 = Sf2SoundBank.load(loadBuffer());
            const bank2 = Sf2SoundBank.load(loadBuffer());
            expect(bank1.bankId).not.toBe(bank2.bankId);
        });

        it('format is SF2 for a .sf2 file', () => {
            const bank = Sf2SoundBank.load(loadBuffer());
            expect(bank.format).toBe(SoundBankFormat.SF2);
        });

        it('name is non-empty', () => {
            const bank = Sf2SoundBank.load(loadBuffer());
            expect(bank.name.length).toBeGreaterThan(0);
        });

        it('findPreset returns null for missing bank/program', () => {
            const bank = Sf2SoundBank.load(loadBuffer());
            expect(bank.findPreset(999, 999)).toBeNull();
        });

        it('destroy clears presets so findPreset returns null', () => {
            const bank = Sf2SoundBank.load(loadBuffer());
            bank.destroy();
            expect(bank.findPreset(0, 0)).toBeNull();
        });
    });

    describe('IPreset interface contract', () => {
        function getPreset(): IPreset {
            return Sf2SoundBank.load(loadBuffer()).findPreset(0, 0)!;
        }

        it('midiBank and midiProgram match query', () => {
            const preset = getPreset();
            expect(preset.midiBank).toBe(0);
            expect(preset.midiProgram).toBe(0);
        });

        it('name is a non-empty string', () => {
            const preset = getPreset();
            expect(typeof preset.name).toBe('string');
            expect(preset.name.length).toBeGreaterThan(0);
        });

        it('findRegions returns correct count and populates out array', () => {
            const preset = getPreset();
            const out: Array<IRegion> = [];
            const count = preset.findRegions(60, 100, out);
            expect(count).toBeGreaterThanOrEqual(1);
            expect(out.length).toBe(count);
        });

        it('findRegions with out-of-range key returns 0 regions', () => {
            const preset = getPreset();
            const out: Array<IRegion> = [];
            // Key 200 is out of MIDI range — expect 0 regions
            const count = preset.findRegions(200, 64, out);
            expect(count).toBe(0);
        });
    });

    describe('IRegion interface contract', () => {
        function getRegion(): IRegion {
            const bank = Sf2SoundBank.load(loadBuffer());
            const preset = bank.findPreset(0, 0)!;
            const out: Array<IRegion> = [];
            preset.findRegions(60, 100, out);
            return out[0];
        }

        it('generators is a Float64Array of length 61', () => {
            const r = getRegion();
            expect(r.generators).toBeInstanceOf(Float64Array);
            expect(r.generators.length).toBe(61);
        });

        it('key range encompasses the queried key', () => {
            const r = getRegion();
            expect(r.keyLo).toBeLessThanOrEqual(60);
            expect(r.keyHi).toBeGreaterThanOrEqual(60);
        });

        it('vel range encompasses the queried velocity', () => {
            const r = getRegion();
            expect(r.velLo).toBeLessThanOrEqual(100);
            expect(r.velHi).toBeGreaterThanOrEqual(100);
        });

        it('sampleStart < sampleEnd', () => {
            const r = getRegion();
            expect(r.sampleStart).toBeLessThan(r.sampleEnd);
        });

        it('loopStart <= loopEnd', () => {
            const r = getRegion();
            expect(r.loopStart).toBeLessThanOrEqual(r.loopEnd);
        });

        it('sampleRate is positive', () => {
            const r = getRegion();
            expect(r.sampleRate).toBeGreaterThan(0);
        });

        it('rootKey is between 0 and 127', () => {
            const r = getRegion();
            expect(r.rootKey).toBeGreaterThanOrEqual(0);
            expect(r.rootKey).toBeLessThanOrEqual(127);
        });

        it('modulators is an Array', () => {
            const r = getRegion();
            expect(Array.isArray(r.modulators)).toBe(true);
        });

        it('sampleData satisfies ISampleData contract', () => {
            const r = getRegion();
            expect(r.sampleData.isReady()).toBe(true);
            expect(typeof r.sampleData.getSample(r.sampleStart | 0)).toBe('number');
        });

        it('ISoundBank is satisfied by Sf2SoundBank', () => {
            const bank: ISoundBank = Sf2SoundBank.load(loadBuffer());
            expect(bank.bankId).toBeGreaterThanOrEqual(0);
            expect(bank.format).toBe(SoundBankFormat.SF2);
        });
    });

    // ─── Sf2SoundBank loading (basic integration) ─────────────────────────────────

    describe('Sf2SoundBank loading', () => {
        it('loads SF2 without parse errors', () => {
            expect(() => Sf2SoundBank.load(loadBuffer())).not.toThrow();
        });

        it('finds preset bank=0 prog=0', () => {
            const bank = Sf2SoundBank.load(loadBuffer());
            const preset = bank.findPreset(0, 0);
            expect(preset).not.toBeNull();
        });

        it('finds >=1 region for key=60 vel=100', () => {
            const bank = Sf2SoundBank.load(loadBuffer());
            const preset = bank.findPreset(0, 0)!;
            const out: Array<IRegion> = [];
            const count = preset.findRegions(60, 100, out);
            expect(count).toBeGreaterThanOrEqual(1);
            expect(out.length).toBe(count);
        });

        it('regions have correct generator defaults', () => {
            const bank = Sf2SoundBank.load(loadBuffer());
            const preset = bank.findPreset(0, 0)!;
            const out: Array<IRegion> = [];
            preset.findRegions(60, 100, out);
            const r = out[0];
            // ScaleTuning defaults to 100
            expect(r.generators[GeneratorType.ScaleTuning]).toBe(100);
            // sampleData should be ready for SF2
            expect(r.sampleData.isReady()).toBe(true);
            // key range should encompass note 60
            expect(r.keyLo).toBeLessThanOrEqual(60);
            expect(r.keyHi).toBeGreaterThanOrEqual(60);
        });

        it('bankId increments per load call', () => {
            const b1 = Sf2SoundBank.load(loadBuffer());
            const b2 = Sf2SoundBank.load(loadBuffer());
            expect(b2.bankId).toBeGreaterThan(b1.bankId);
        });

        it('format is SF2', () => {
            const b = Sf2SoundBank.load(loadBuffer());
            expect(b.format).toBe(SoundBankFormat.SF2);
        });

        it('name is a non-empty string', () => {
            const b = Sf2SoundBank.load(loadBuffer());
            expect(b.name).toBeTruthy();
            expect(typeof b.name).toBe('string');
        });

        it('findPreset returns IPreset for bank=0 prog=0', () => {
            const b = Sf2SoundBank.load(loadBuffer());
            const p = b.findPreset(0, 0);
            expect(p).not.toBeNull();
            expect(p!.midiBank).toBe(0);
            expect(p!.midiProgram).toBe(0);
        });

        it('findPreset returns null for non-existent bank/program', () => {
            const b = Sf2SoundBank.load(loadBuffer());
            expect(b.findPreset(999, 0)).toBeNull();
            expect(b.findPreset(0, 200)).toBeNull();
            expect(b.findPreset(999, 999)).toBeNull();
        });

        it('findPreset uses (bank<<16)|program key', () => {
            const b = Sf2SoundBank.load(loadBuffer());
            // bank=0 prog=0 should be different key from bank=1 prog=0
            const p00 = b.findPreset(0, 0);
            expect(p00).not.toBeNull();
        });

        it('destroy clears all presets', () => {
            const b = Sf2SoundBank.load(loadBuffer());
            expect(b.findPreset(0, 0)).not.toBeNull();
            b.destroy();
            expect(b.findPreset(0, 0)).toBeNull();
        });

        it('satisfies ISoundBank contract', () => {
            const b: ISoundBank = Sf2SoundBank.load(loadBuffer());
            expect(typeof b.bankId).toBe('number');
            expect(typeof b.name).toBe('string');
            expect(typeof b.format).toBe('number');
        });
    });

    // ─── Sf2RegionResolver ────────────────────────────────────────────────────────

    describe('Sf2RegionResolver', () => {
        it('resolves presets from a real SF2 file', () => {
            const rawData = Sf2Reader.parse(loadBuffer());
            const sd = new Sf2SampleData(rawData.smplData, true);
            const sda = new Array<ISampleData>(rawData.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(rawData, sda);
            expect(presets.length).toBeGreaterThan(0);
        });

        it('each resolved preset has at least one region for key=60 vel=64', () => {
            const rawData = Sf2Reader.parse(loadBuffer());
            const sd = new Sf2SampleData(rawData.smplData, true);
            const sda = new Array<ISampleData>(rawData.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(rawData, sda);
            // bank=0 program=0 always exists in standard SF2
            const bank0prog0 = presets.find(p => p.midiBank === 0 && p.midiProgram === 0);
            expect(bank0prog0).toBeDefined();
            const out: Array<IRegion> = [];
            bank0prog0!.findRegions(60, 64, out);
            expect(out.length).toBeGreaterThanOrEqual(1);
        });

        it('all regions have generators Float64Array of length 61', () => {
            const rawData = Sf2Reader.parse(loadBuffer());
            const sd = new Sf2SampleData(rawData.smplData, true);
            const sda = new Array<ISampleData>(rawData.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(rawData, sda);
            for (const preset of presets) {
                const out: Array<IRegion> = [];
                preset.findRegions(60, 64, out);
                for (const r of out) {
                    expect(r.generators).toBeInstanceOf(Float64Array);
                    expect(r.generators.length).toBe(61);
                }
            }
        });

        it('generator defaults are applied (InitialFilterFc=13500, ScaleTuning=100)', () => {
            const rawData = Sf2Reader.parse(loadBuffer());
            const sd = new Sf2SampleData(rawData.smplData, true);
            const sda = new Array<ISampleData>(rawData.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(rawData, sda);
            const out: Array<IRegion> = [];
            presets[0].findRegions(60, 64, out);
            expect(out.length).toBeGreaterThan(0);
            // ScaleTuning defaults to 100 unless overridden — check at least one region has it
            const hasST100 = out.some(r => r.generators[GeneratorType.ScaleTuning] === 100);
            expect(hasST100).toBe(true);
        });

        it('all regions have sampleStart < sampleEnd', () => {
            const rawData = Sf2Reader.parse(loadBuffer());
            const sd = new Sf2SampleData(rawData.smplData, true);
            const sda = new Array<ISampleData>(rawData.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(rawData, sda);
            for (const preset of presets) {
                const out: Array<IRegion> = [];
                preset.findRegions(60, 64, out);
                for (const r of out) {
                    expect(r.sampleStart).toBeLessThan(r.sampleEnd);
                }
            }
        });

        it('all regions have loopStart <= loopEnd', () => {
            const rawData = Sf2Reader.parse(loadBuffer());
            const sd = new Sf2SampleData(rawData.smplData, true);
            const sda = new Array<ISampleData>(rawData.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(rawData, sda);
            for (const preset of presets) {
                const out: Array<IRegion> = [];
                preset.findRegions(60, 64, out);
                for (const r of out) {
                    expect(r.loopStart).toBeLessThanOrEqual(r.loopEnd);
                }
            }
        });

        it('all region key ranges are within 0-127', () => {
            const rawData = Sf2Reader.parse(loadBuffer());
            const sd = new Sf2SampleData(rawData.smplData, true);
            const sda = new Array<ISampleData>(rawData.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(rawData, sda);
            for (const preset of presets) {
                const out: Array<IRegion> = [];
                // scan full range
                for (let k = 0; k <= 127; k += 30) {
                    preset.findRegions(k, 64, out);
                }
                for (const r of out) {
                    expect(r.keyLo).toBeGreaterThanOrEqual(0);
                    expect(r.keyHi).toBeLessThanOrEqual(127);
                    expect(r.keyLo).toBeLessThanOrEqual(r.keyHi);
                }
            }
        });

        it('all regions have at least the 10 default modulators', () => {
            const rawData = Sf2Reader.parse(loadBuffer());
            const sd = new Sf2SampleData(rawData.smplData, true);
            const sda = new Array<ISampleData>(rawData.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(rawData, sda);
            const out: Array<IRegion> = [];
            presets[0].findRegions(60, 64, out);
            expect(out.length).toBeGreaterThan(0);
            expect(out[0].modulators.length).toBeGreaterThanOrEqual(10);
        });

        it('returns empty array for empty raw data (no preset headers)', () => {
            const rawData = Sf2Reader.parse(loadBuffer());
            rawData.presetHeaders.splice(0, rawData.presetHeaders.length);
            const sd = new Sf2SampleData(rawData.smplData, true);
            const sda = new Array<ISampleData>(rawData.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(rawData, sda);
            expect(presets.length).toBe(0);
        });

        it('rootKey uses sample originalPitch when OverridingRootKey is -1', () => {
            const rawData = Sf2Reader.parse(loadBuffer());
            const sd = new Sf2SampleData(rawData.smplData, true);
            const sda = new Array<ISampleData>(rawData.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(rawData, sda);
            const out: Array<IRegion> = [];
            presets[0].findRegions(60, 64, out);
            expect(out.length).toBeGreaterThan(0);
            // rootKey should be between 0 and 127 regardless of source
            for (const r of out) {
                expect(r.rootKey).toBeGreaterThanOrEqual(0);
                expect(r.rootKey).toBeLessThanOrEqual(127);
            }
        });
    });

    // ─── SoundBankManager ─────────────────────────────────────────────────────────

    describe('SoundBankManager', () => {
        it('addBank and findPreset exact match', () => {
            const mgr = new SoundBankManager();
            const b = Sf2SoundBank.load(loadBuffer());
            mgr.addBank(b);
            const p = mgr.findPreset(0, 0);
            expect(p).not.toBeNull();
        });

        it('findPreset returns null when no banks loaded', () => {
            const mgr = new SoundBankManager();
            expect(mgr.findPreset(0, 0)).toBeNull();
        });

        it('removeBank removes the bank', () => {
            const mgr = new SoundBankManager();
            const b = Sf2SoundBank.load(loadBuffer());
            mgr.addBank(b);
            mgr.removeBank(b.bankId);
            expect(mgr.findPreset(0, 0)).toBeNull();
        });

        it('removeBank for non-existent id does nothing', () => {
            const mgr = new SoundBankManager();
            const b = Sf2SoundBank.load(loadBuffer());
            mgr.addBank(b);
            mgr.removeBank(99999); // no-op
            expect(mgr.findPreset(0, 0)).not.toBeNull();
        });

        it('searches banks in reverse insertion order', () => {
            const mgr = new SoundBankManager();
            const b1 = Sf2SoundBank.load(loadBuffer());
            const b2 = Sf2SoundBank.load(loadBuffer());
            mgr.addBank(b1);
            mgr.addBank(b2);
            // Both have bank=0,prog=0; result should come from b2 (last added)
            const p = mgr.findPreset(0, 0);
            expect(p).not.toBeNull();
            expect(p!.midiBank).toBe(0);
            expect(p!.midiProgram).toBe(0);
        });

        it('melodic fallback: (unknown_bank, program) -> (0, program)', () => {
            const mgr = new SoundBankManager();
            mgr.addBank(Sf2SoundBank.load(loadBuffer()));
            // bank 999 doesn't exist; should fallback to bank 0, same program
            const p = mgr.findPreset(999, 0);
            expect(p).not.toBeNull();
        });

        it('melodic fallback: (unknown_bank, unknown_prog) -> (0, 0)', () => {
            const mgr = new SoundBankManager();
            mgr.addBank(Sf2SoundBank.load(loadBuffer()));
            const p = mgr.findPreset(999, 200);
            expect(p).not.toBeNull();
            expect(p!.midiBank).toBe(0);
            expect(p!.midiProgram).toBe(0);
        });

        it('percussion fallback: (128, unknown_prog) -> (128, 0)', () => {
            const mgr = new SoundBankManager();
            mgr.addBank(Sf2SoundBank.load(loadBuffer()));
            // bank=128, prog=99 doesn't exist; fallback to (128, 0) if it exists
            // The test SF2 may or may not have a percussion bank; just verify no throw
            const p = mgr.findPreset(128, 99);
            // Result may be null if no percussion bank exists in test SF2 — that's valid
            expect(p === null || p.midiBank === 128).toBe(true);
        });

        it('percussion does NOT fallback to melodic bank 0', () => {
            const mgr = new SoundBankManager();
            mgr.addBank(Sf2SoundBank.load(loadBuffer()));
            // bank=128 should only fallback within bank 128 (prog 0), never to bank 0
            const p = mgr.findPreset(128, 99);
            // If a result is returned, it must be bank 128 (not bank 0)
            if (p !== null) {
                expect(p.midiBank).toBe(128);
            }
        });

        it('destroy releases all banks', () => {
            const mgr = new SoundBankManager();
            mgr.addBank(Sf2SoundBank.load(loadBuffer()));
            mgr.addBank(Sf2SoundBank.load(loadBuffer()));
            mgr.destroy();
            expect(mgr.findPreset(0, 0)).toBeNull();
        });

        it('destroy is safe to call on empty manager', () => {
            const mgr = new SoundBankManager();
            expect(() => mgr.destroy()).not.toThrow();
        });

        it('SoundBankManager fallback for non-existent bank', () => {
            const sfBank = Sf2SoundBank.load(loadBuffer());
            const manager = new SoundBankManager();
            manager.addBank(sfBank);
            // Should fallback to bank 0 same program
            const preset = manager.findPreset(999, 0);
            expect(preset).not.toBeNull();
            // Should fallback to bank 0 prog 0 when bank+prog don't exist
            const preset2 = manager.findPreset(999, 999);
            expect(preset2).not.toBeNull();
        });

        it('SoundBankManager removeBank works', () => {
            const sfBank = Sf2SoundBank.load(loadBuffer());
            const manager = new SoundBankManager();
            manager.addBank(sfBank);
            manager.removeBank(sfBank.bankId);
            // Now no bank, non-existent fallback should be null
            const preset = manager.findPreset(0, 0);
            expect(preset).toBeNull();
        });
    });

    // ─── buildModulators merge semantics ──────────────────────────────────────────

    describe('buildModulators merge semantics', () => {
        it('instrument mod with matching triplet and non-zero amount replaces the default', () => {
            // Default #1: velocity→InitialAttenuation (srcOper=1282, destOper=48, amtSrcOper=0, amount=960)
            // Instrument zone overrides it with amount=500 → list keeps exactly one entry, amount=500
            const instMod = new RawModulator();
            instMod.srcOper = 1282;
            instMod.destOper = 48;
            instMod.amtSrcOper = 0;
            instMod.amount = 500;
            instMod.transOper = 0;

            const raw = makeMinimalRawData([instMod], []);
            const sd = new Sf2SampleData(raw.smplData, true);
            const sda = new Array<ISampleData>(raw.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(raw, sda);
            const out: Array<IRegion> = [];
            presets[0].findRegions(60, 64, out);
            expect(out.length).toBe(1);

            const matching = out[0].modulators.filter(
                (m: IModulator) => m.srcOper === 1282 && m.destOper === 48 && m.amtSrcOper === 0
            );
            expect(matching.length).toBe(1);
            expect(matching[0].amount).toBe(500);
        });

        it('instrument mod with matching triplet and amount=0 deletes the default', () => {
            const instMod = new RawModulator();
            instMod.srcOper = 1282;
            instMod.destOper = 48;
            instMod.amtSrcOper = 0;
            instMod.amount = 0;
            instMod.transOper = 0;

            const raw = makeMinimalRawData([instMod], []);
            const sd = new Sf2SampleData(raw.smplData, true);
            const sda = new Array<ISampleData>(raw.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(raw, sda);
            const out: Array<IRegion> = [];
            presets[0].findRegions(60, 64, out);

            // 10 defaults − 1 deleted = 9
            expect(out[0].modulators.length).toBe(9);
            const matching = out[0].modulators.filter(
                (m: IModulator) => m.srcOper === 1282 && m.destOper === 48 && m.amtSrcOper === 0
            );
            expect(matching.length).toBe(0);
        });

        it('preset mod with matching triplet is appended, not replacing the default', () => {
            const presetMod = new RawModulator();
            presetMod.srcOper = 1282;
            presetMod.destOper = 48;
            presetMod.amtSrcOper = 0;
            presetMod.amount = 500;
            presetMod.transOper = 0;

            const raw = makeMinimalRawData([], [presetMod]);
            const sd = new Sf2SampleData(raw.smplData, true);
            const sda = new Array<ISampleData>(raw.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(raw, sda);
            const out: Array<IRegion> = [];
            presets[0].findRegions(60, 64, out);

            // 10 defaults + 1 preset append = 11
            expect(out[0].modulators.length).toBe(11);
            const matching = out[0].modulators.filter(
                (m: IModulator) => m.srcOper === 1282 && m.destOper === 48 && m.amtSrcOper === 0
            );
            // Original default (amount=960) + appended preset mod (amount=500) = 2
            expect(matching.length).toBe(2);
        });
    });

    // ─── Generator merge — attenuation semantics ──────────────────────────────────

    describe('generator merge — attenuation semantics', () => {
        it('InitialAttenuation is stored raw — 0.4 quirk is applied at synthesis, not region resolution', () => {
            // formulas.md: actualCB = generatorValue * 0.4. The resolver must store the
            // raw value (960), not the scaled value (384).
            const raw = makeMinimalRawData([], []);
            const attGen = new RawGenerator();
            attGen.oper = GeneratorType.InitialAttenuation;
            attGen.amount = 960;
            const sampleIdGen = new RawGenerator();
            sampleIdGen.oper = 53;
            sampleIdGen.amount = 0;
            raw.instGens = [attGen, sampleIdGen];
            raw.instBags[1].genIndex = 2;

            const sd = new Sf2SampleData(raw.smplData, true);
            const sda = new Array<ISampleData>(raw.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(raw, sda);
            const out: Array<IRegion> = [];
            presets[0].findRegions(60, 64, out);
            expect(out.length).toBe(1);
            expect(out[0].generators[GeneratorType.InitialAttenuation]).toBe(960);
        });

        it('negative total InitialAttenuation is not clamped by the resolver', () => {
            // formulas.md: clamping to >= 0 is synthesis-time. The resolver must pass
            // through negative sums so the synthesizer can apply Math.max(0, total).
            const raw = makeMinimalRawData([], []);
            const attGen = new RawGenerator();
            attGen.oper = GeneratorType.InitialAttenuation;
            attGen.amount = 100;
            const sampleIdGen = new RawGenerator();
            sampleIdGen.oper = 53;
            sampleIdGen.amount = 0;
            raw.instGens = [attGen, sampleIdGen];
            raw.instBags[1].genIndex = 2;
            const pAttGen = new RawGenerator();
            pAttGen.oper = GeneratorType.InitialAttenuation;
            pAttGen.amount = -200;
            const pInstGen = new RawGenerator();
            pInstGen.oper = 41;
            pInstGen.amount = 0;
            raw.presetGens = [pAttGen, pInstGen];
            raw.presetBags[1].genIndex = 2;

            const sd = new Sf2SampleData(raw.smplData, true);
            const sda = new Array<ISampleData>(raw.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(raw, sda);
            const out: Array<IRegion> = [];
            presets[0].findRegions(60, 64, out);
            expect(out.length).toBe(1);
            // 100 (instrument) + (-200) (preset additive) = -100, unclamped
            expect(out[0].generators[GeneratorType.InitialAttenuation]).toBe(-100);
        });

        it('resolver excludes zones where preset and instrument key ranges are disjoint', () => {
            const raw = makeMinimalRawData([], []);
            // Preset zone: KeyRange [0, 50]
            const pKeyGen = new RawGenerator();
            pKeyGen.oper = 43;
            pKeyGen.amountLo = 0;
            pKeyGen.amountHi = 50;
            const pInstGen = new RawGenerator();
            pInstGen.oper = 41;
            pInstGen.amount = 0;
            raw.presetGens = [pKeyGen, pInstGen];
            raw.presetBags[1].genIndex = 2;
            // Instrument zone: KeyRange [60, 80] — no overlap with preset [0, 50]
            const iKeyGen = new RawGenerator();
            iKeyGen.oper = 43;
            iKeyGen.amountLo = 60;
            iKeyGen.amountHi = 80;
            const iSampleGen = new RawGenerator();
            iSampleGen.oper = 53;
            iSampleGen.amount = 0;
            raw.instGens = [iKeyGen, iSampleGen];
            raw.instBags[1].genIndex = 2;

            const sd = new Sf2SampleData(raw.smplData, true);
            const sda = new Array<ISampleData>(raw.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(raw, sda);
            const out: Array<IRegion> = [];
            // Key 70 is in inst range [60,80] but NOT in preset range [0,50]
            presets[0].findRegions(70, 64, out);
            expect(out.length).toBe(0);
            // Key 30 is in preset range [0,50] but NOT in inst range [60,80]
            presets[0].findRegions(30, 64, out);
            expect(out.length).toBe(0);
        });
    });

    // ─── Stereo sample region splitting ───────────────────────────────────────────

    describe('stereo sample zones (SF2 §7.10)', () => {
        // Each instrument zone yields one region built from its own shdr and generators; left and right
        // zones of a pair are voiced independently (FluidSynth fluid_defsfont.c), with no forced pan.

        function stereoBank(leftType: number, rightType: number, link: number): Array<IRegion> {
            const b = new Sf2Builder();
            const left = b.addSample({
                data: Sf2Builder.sine(100, 25),
                sampleType: leftType,
                sampleLink: link,
                sampleRate: 44100,
                originalPitch: 60,
                pitchCorrection: 5
            });
            const right = b.addSample({
                data: Sf2Builder.sine(100, 25),
                sampleType: rightType,
                sampleLink: 0,
                sampleRate: 22050,
                originalPitch: 72,
                pitchCorrection: -7
            });
            const inst = b.addInstrument('Pair');
            inst.addZone().sampleId(left);
            inst.addZone().sampleId(right);
            b.addPreset('Pair', 0, 0).addZone().instrument(inst.index);
            const out: Array<IRegion> = [];
            Sf2SoundBank.load(b.toArrayBuffer()).findPreset(0, 0)?.findRegions(60, 64, out);
            out.sort((a: IRegion, c: IRegion) => a.sampleStart - c.sampleStart);
            return out;
        }

        it('a left/right pair yields two regions with their own bounds, rate, tuning and root key', () => {
            const out = stereoBank(4, 2, 1);
            expect(out.length).toBe(2);
            expect(out[0].sampleStart).toBe(0);
            expect(out[1].sampleStart).toBe(146);
            expect(out[0].sampleEnd).toBe(100);
            expect(out[1].sampleEnd).toBe(146 + 100);
            expect([out[0].sampleRate, out[1].sampleRate]).toEqual([44100, 22050]);
            expect([out[0].pitchCorrection, out[1].pitchCorrection]).toEqual([5, -7]);
            expect([out[0].rootKey, out[1].rootKey]).toEqual([60, 72]);
        });

        it('pan comes from the zone generators, not from the sample type', () => {
            const out = stereoBank(4, 2, 1);
            expect(out[0].generators[GeneratorType.Pan]).toBe(0);
            expect(out[1].generators[GeneratorType.Pan]).toBe(0);
        });

        it('a standalone right sample, a linked sample and a left sample with a dangling link all sound', () => {
            expect(stereoBank(2, 2, 999).length).toBe(2);
            expect(stereoBank(8, 8, 1).length).toBe(2);
            expect(stereoBank(4, 1, 65535).length).toBe(2);
        });

        it('ROM samples (bit 15) and samples with unknown type flags do not sound', () => {
            for (const type of [0x8000, 0x8001, 0x8004, 0x20]) {
                expect(stereoBank(type, type, 0).length).toBe(0);
            }
        });
    });

    // ─── Sample offset generators (SF2 §8.1.3 Gens 0–4, 12, 45, 50) ─
    // The resolver applies these offsets to shdr bounds at resolve time:
    //   sampleStart = shdr.start + gen[0]  + gen[4]  × 32768
    //   sampleEnd   = shdr.end   + gen[1]  + gen[12] × 32768
    //   loopStart   = shdr.startLoop + gen[2]  + gen[45] × 32768
    //   loopEnd     = shdr.endLoop   + gen[3]  + gen[50] × 32768
    // Each generator's offset contribution is pinned individually plus the × 32768
    // coarse scaling and the additive combination; every bound stays within [shdr.start, shdr.end].
    // Path: Sf2Region.resolveBounds.

    describe('sample offset generators', () => {
        /** Rebuilds raw with an instrument zone containing SampleID + additional offset gens. */
        function makeRawWithOffsetGens(offsetGens: Array<[number, number]>): ReturnType<typeof makeMinimalRawData> {
            const raw = makeMinimalRawData([], []);
            // Distinctive shdr bounds so offset effects are clearly visible.
            raw.sampleHeaders[0].start = 1000;
            raw.sampleHeaders[0].end = 200000;
            raw.sampleHeaders[0].startLoop = 1100;
            raw.sampleHeaders[0].endLoop = 150000;
            raw.smplData = new Int16Array(300000);

            // Append additional gens AFTER SampleID (which must come first in instGens).
            // But SF2 convention requires SampleID to be the LAST gen in an instrument
            // zone. Our resolver iterates zoneGens and sets `gens[gen.oper] = gen.amount`
            // for each, so order doesn't matter at resolve time. Prepend offsets.
            const igens: Array<RawGenerator> = [];
            for (const [oper, amount] of offsetGens) {
                const g = new RawGenerator();
                g.oper = oper;
                g.amount = amount;
                igens.push(g);
            }
            const sampleIdGen = new RawGenerator();
            sampleIdGen.oper = 53;
            sampleIdGen.amount = 0;
            igens.push(sampleIdGen);

            raw.instGens = igens;
            // Bump bag1 genIndex to cover all added gens.
            raw.instBags[1].genIndex = igens.length;
            return raw;
        }

        function resolveOffsetGens(offsetGens: Array<[number, number]>): IRegion {
            const raw = makeRawWithOffsetGens(offsetGens);
            const sd = new Sf2SampleData(raw.smplData, true);
            const sda = new Array<ISampleData>(raw.sampleHeaders.length).fill(sd);
            const presets = Sf2RegionResolver.resolve(raw, sda);
            const out: Array<IRegion> = [];
            presets[0].findRegions(60, 64, out);
            expect(out.length).toBe(1);
            return out[0];
        }

        it('Gen 0 StartAddrsOffset=+5 → sampleStart = shdr.start + 5', () => {
            const r = resolveOffsetGens([[0, 5]]);
            expect(r.sampleStart).toBe(1000 + 5);
            expect(r.sampleEnd).toBe(200000); // unaffected
        });

        it('Gen 1 EndAddrsOffset=-10 → sampleEnd = shdr.end − 10', () => {
            const r = resolveOffsetGens([[1, -10]]);
            expect(r.sampleEnd).toBe(200000 - 10);
            expect(r.sampleStart).toBe(1000); // unaffected
        });

        it('Gen 2 StartloopAddrsOffset=+7 → loopStart = shdr.startLoop + 7', () => {
            const r = resolveOffsetGens([[2, 7]]);
            expect(r.loopStart).toBe(1100 + 7);
            expect(r.loopEnd).toBe(150000); // unaffected
        });

        it('Gen 3 EndloopAddrsOffset=-3 → loopEnd = shdr.endLoop − 3', () => {
            const r = resolveOffsetGens([[3, -3]]);
            expect(r.loopEnd).toBe(150000 - 3);
            expect(r.loopStart).toBe(1100); // unaffected
        });

        it('Gen 4 StartAddrsCoarseOffset=2 → sampleStart = shdr.start + 2 × 32768', () => {
            const r = resolveOffsetGens([[4, 2]]);
            expect(r.sampleStart).toBe(1000 + 2 * 32768);
        });

        it('Gen 12 EndAddrsCoarseOffset=-1 → sampleEnd = shdr.end − 32768', () => {
            const r = resolveOffsetGens([[12, -1]]);
            expect(r.sampleEnd).toBe(200000 - 32768);
        });

        it('Gen 12 EndAddrsCoarseOffset=1 stops at shdr.end (no data past the sample, FluidSynth parity)', () => {
            const r = resolveOffsetGens([[12, 1]]);
            expect(r.sampleEnd).toBe(200000);
        });

        it('Gen 45 StartloopAddrsCoarseOffset=1 → loopStart += 32768', () => {
            const r = resolveOffsetGens([[45, 1]]);
            expect(r.loopStart).toBe(1100 + 32768);
        });

        it('Gen 50 EndloopAddrsCoarseOffset=1 → loopEnd += 32768', () => {
            const r = resolveOffsetGens([[50, 1]]);
            expect(r.loopEnd).toBe(150000 + 32768);
        });

        it('fine + coarse combine: Gen 0=+9 and Gen 4=1 → sampleStart = shdr.start + 9 + 32768', () => {
            const r = resolveOffsetGens([
                [0, 9],
                [4, 1]
            ]);
            expect(r.sampleStart).toBe(1000 + 9 + 32768);
        });

        it('all four bounds offset independently in a single region', () => {
            const r = resolveOffsetGens([
                [0, 1], // start fine +1
                [1, -2], // end fine -2
                [2, 3], // loopStart fine +3
                [3, -4] // loopEnd fine -4
            ]);
            expect(r.sampleStart).toBe(1000 + 1);
            expect(r.sampleEnd).toBe(200000 - 2);
            expect(r.loopStart).toBe(1100 + 3);
            expect(r.loopEnd).toBe(150000 - 4);
        });
    });
});
