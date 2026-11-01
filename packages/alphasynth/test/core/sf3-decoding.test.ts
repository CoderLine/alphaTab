import type { IOggVorbisDecodeJob } from '@coderline/alphasynth/core/audio/IOggVorbisDecodeJob';
import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import { OggVorbisOneShotJob } from '@coderline/alphasynth/core/audio/OggVorbisOneShotJob';
import { VorbisDecodeJob } from '@coderline/alphasynth/core/audio/ogg/VorbisDecodeJob';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { IPreset } from '@coderline/alphasynth/core/bank/IPreset';
import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import { SoundBankManager } from '@coderline/alphasynth/core/bank/SoundBankManager';
import { DecodedSampleData } from '@coderline/alphasynth/core/soundfont/DecodedSampleData';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * Mock decoder that returns a fixed-length block of silence.
 *
 * @internal
 */
class Sf3DecodingMockDecoder implements IOggVorbisDecoder {
    readonly decodedSamples: number;
    callCount: number = 0;

    constructor(decodedSamples: number = 100) {
        this.decodedSamples = decodedSamples;
    }

    beginDecode(data: Uint8Array): IOggVorbisDecodeJob {
        return new OggVorbisOneShotJob(this, data);
    }

    decode(_data: Uint8Array): Int16Array {
        this.callCount++;
        return new Int16Array(this.decodedSamples);
    }
}

describe('SF3 Decoding', () => {
    describe('SampleDecodeRequest', () => {
        it('defaults to bank=0, program=0, keys=null', () => {
            const req = new SampleDecodeRequest();
            expect(req.midiBank).toBe(0);
            expect(req.midiProgram).toBe(0);
            expect(req.keys).toBeNull();
        });

        it('accepts custom bank/program/keys', () => {
            const req = new SampleDecodeRequest();
            req.midiBank = 128;
            req.midiProgram = 1;
            req.keys = new Int32Array([60, 64, 67]);
            expect(req.midiBank).toBe(128);
            expect(req.midiProgram).toBe(1);
            expect(req.keys).not.toBeNull();
            expect(req.keys![0]).toBe(60);
        });
    });

    describe('DecodedSampleData', () => {
        it('starts not ready and returns 0', () => {
            const dsd = new DecodedSampleData();
            expect(dsd.isReady()).toBe(false);
            expect(dsd.getSample(0)).toBe(0);
            expect(dsd.getSample(100)).toBe(0);
            expect(dsd.decodedLength).toBe(0);
        });

        it('becomes ready after setData and returns correct samples', () => {
            const dsd = new DecodedSampleData();
            const pcm = new Int16Array([1000, 2000, 3000, 4000]);
            dsd.setData(pcm);

            expect(dsd.isReady()).toBe(true);
            expect(dsd.decodedLength).toBe(4);
            expect(dsd.getSample(0)).toBe(1000);
            expect(dsd.getSample(1)).toBe(2000);
            expect(dsd.getSample(2)).toBe(3000);
            expect(dsd.getSample(3)).toBe(4000);
        });
    });

    describe('Synthesizer.decodeSamples (SF2 bank no-op)', () => {
        function loadSf2(): ArrayBuffer {
            return TestData.loadArrayBuffer('test-data/core/sf_spec_test.sf2');
        }

        it('decodeSamples is a no-op for SF2 banks without crashing', () => {
            const synth = new Synthesizer(44100);
            synth.loadSoundBank(loadSf2());

            const decoder = new Sf3DecodingMockDecoder(100);
            const req = new SampleDecodeRequest();
            req.midiBank = 0;
            req.midiProgram = 0;

            expect(() => synth.decodeSamples(req, decoder)).not.toThrow();
            // SF2 bank has no OGG decoding; decoder should not be called
            expect(decoder.callCount).toBe(0);

            synth.destroy();
        });

        it('SF2 noteOn works normally (samples always ready)', () => {
            const synth = new Synthesizer(44100);
            synth.loadSoundBank(loadSf2());
            synth.noteOn(0, 60, 100);
            const output = new Float32Array(256);
            expect(() => synth.synthesize(output)).not.toThrow();
            synth.destroy();
        });
    });

    describe('SoundBankManager.decodeSamples wiring', () => {
        it('decodeSamples is accessible on Synthesizer', () => {
            const synth = new Synthesizer(44100);
            const req = new SampleDecodeRequest();
            expect(() => synth.decodeSamples(req, new Sf3DecodingMockDecoder(100))).not.toThrow();
            synth.destroy();
        });

        it('Sf2SoundBank.decodeSamplesForPreset is a no-op for SF2', () => {
            const ab = TestData.loadArrayBuffer('test-data/core/sf_spec_test.sf2');
            const bank = Sf2SoundBank.load(ab);
            const decoder = new Sf3DecodingMockDecoder(100);
            const req = new SampleDecodeRequest();
            req.midiBank = 0;
            req.midiProgram = 0;
            expect(() => bank.decodeSamplesForPreset(req, decoder)).not.toThrow();
            expect(decoder.callCount).toBe(0);
            bank.destroy();
        });
    });
});

/**
 * @internal
 */
class Sf3DecodingTestHelpers {
    static readonly fluidR3Path: string = 'test-data/core/FluidR3Mono_GM.sf3';
}

describe('FluidR3Mono_GM.sf3 — full decode', () => {
    let bank: Sf2SoundBank;
    let allPresets: Array<IPreset>;

    let loaded = false;

    function ensureLoaded(): void {
        if (loaded) {
            return;
        }
        loaded = true;
        const ab = TestData.loadArrayBuffer(Sf3DecodingTestHelpers.fluidR3Path);
        bank = Sf2SoundBank.load(ab);
        allPresets = bank.getAllPresets();
        allPresets.sort((a, b) =>
            a.midiBank !== b.midiBank ? a.midiBank - b.midiBank : a.midiProgram - b.midiProgram
        );
        console.log(`Loaded "${bank.name}" — ${allPresets.length} presets`);
    }

    it('has at least 128 presets', () => {
        ensureLoaded();
        expect(allPresets.length).toBeGreaterThanOrEqual(128);
    });

    it('decodes samples for every preset (stepwise)', () => {
        ensureLoaded();
        const decoder = new VorbisDecoder();
        const total = allPresets.length;

        for (let i = 0; i < total; i++) {
            const p = allPresets[i];
            const req = new SampleDecodeRequest();
            req.midiBank = p.midiBank;
            req.midiProgram = p.midiProgram;
            bank.decodeSamplesForPreset(req, decoder);
            const pct = (((i + 1) / total) * 100).toFixed(1).padStart(5, ' ');
            console.log(
                `  [${String(i + 1).padStart(3, ' ')}/${total}] ${pct}%  bank=${p.midiBank} prog=${String(p.midiProgram).padStart(3, ' ')} "${p.name}"`
            );
        }
    }, 600_000);
});

// Regression: SoundBankManager.decodeSamples must apply the same GM fallback
// as findPreset so that on-demand SF3 decode covers MIDI files referencing
// banks/programs absent from the sound bank.
//
// Pre-fix behaviour (2026-04 Bad Apple ch5 investigation): the manager
// forwarded the request literally to every bank. Sf2SoundBank's exact
// (bank<<16)|program lookup returned undefined for a missing preset and no
// samples were decoded — yet noteOn's findPreset did fall back, selecting
// a preset whose SF3 samples were never decoded. Every note on that
// channel silently dropped at `!region.sampleData.isReady()`.
//
// FluidR3Mono_GM.sf3 contains (0, 80) "Square Lead" but NOT (1, 80); Bad
// Apple sets CC0=1 + PC=80 on channel 5, which routes through the fallback
// to (0, 80). A fresh `Sf2SoundBank.load` is used (not the shared one from
// the stepwise-decode test above) so the before/after readiness counts are
// reliable.
describe('SoundBankManager.decodeSamples — GM fallback forwarding', () => {
    it('decodeSamples((1, 80)) on FluidR3Mono primes (0, 80) "Square Lead" samples', () => {
        const ab = TestData.loadArrayBuffer(Sf3DecodingTestHelpers.fluidR3Path);
        const freshBank = Sf2SoundBank.load(ab);
        const mgr = new SoundBankManager();
        mgr.addBank(freshBank);

        // Sanity: (1, 80) is the MIDI-level ask; (0, 80) is what findPreset returns.
        const directMiss = freshBank.findPreset(1, 80);
        expect(directMiss).toBeNull();
        const fallback = mgr.findPreset(1, 80);
        expect(fallback).not.toBeNull();
        expect(fallback!.midiBank).toBe(0);
        expect(fallback!.midiProgram).toBe(80);
        expect(fallback!.name).toBe('Square Lead');

        // Before priming: none of (0, 80)'s SF3 samples should be decoded yet
        // because decodeSamplesForPreset has not been called on (0, 80) for
        // this freshly loaded bank.
        const regions: Array<IRegion> = [];
        fallback!.findRegions(69, 100, regions);
        expect(regions.length).toBeGreaterThan(0);
        const readyBefore = regions.filter((r: IRegion) => r.sampleData.isReady()).length;
        expect(readyBefore).toBe(0);

        // Ask the manager to decode what the MIDI requested (1, 80). Without
        // the fallback-forwarding fix this is a silent no-op and readyAfter
        // stays at 0.
        const decoder = new VorbisDecoder();
        const req = new SampleDecodeRequest();
        req.midiBank = 1;
        req.midiProgram = 80;
        mgr.decodeSamples(req, decoder);

        // After priming: every region for (0, 80) must be ready.
        const regionsAfter: Array<IRegion> = [];
        fallback!.findRegions(69, 100, regionsAfter);
        const readyAfter = regionsAfter.filter((r: IRegion) => r.sampleData.isReady()).length;
        expect(readyAfter).toBe(regionsAfter.length);
        expect(readyAfter).toBeGreaterThan(0);

        freshBank.destroy();
    }, 60_000);
});

describe('SoundBankManager.decodeSamples — packet budget', () => {
    it('resumes a stream mid-way and yields the PCM of an unbounded decode', () => {
        const ab = TestData.loadArrayBuffer(Sf3DecodingTestHelpers.fluidR3Path);
        const bounded = new SoundBankManager();
        bounded.addBank(Sf2SoundBank.load(ab));
        const reference = new SoundBankManager();
        reference.addBank(Sf2SoundBank.load(ab));
        const decoder = new VorbisDecoder();

        const full = new SampleDecodeRequest();
        full.midiBank = 0;
        full.midiProgram = 40;
        reference.decodeSamples(full, decoder);
        expect(full.pendingStreams).toBe(0);
        expect(full.decodedStreams).toBeGreaterThan(1);

        const req = new SampleDecodeRequest();
        req.midiBank = 0;
        req.midiProgram = 40;
        req.maxPackets = 6;
        let calls = 0;
        let streams = 0;
        let sawMidStream = false;
        do {
            bounded.decodeSamples(req, decoder);
            expect(req.spentPackets).toBeLessThanOrEqual(6 + VorbisDecodeJob.SetupCost);
            streams += req.decodedStreams;
            if (req.pendingStreams > 0 && req.resumeJob !== null && req.decodedStreams === 0) {
                sawMidStream = true;
            }
            calls++;
        } while (req.pendingStreams > 0 && calls < 100000);

        expect(sawMidStream).toBe(true);
        expect(req.resumeJob).toBeNull();
        expect(streams).toBe(full.decodedStreams);
        expect(calls).toBeGreaterThan(streams);

        const a: Array<IRegion> = [];
        const b: Array<IRegion> = [];
        bounded.findPreset(0, 40)!.findRegions(60, 100, a);
        reference.findPreset(0, 40)!.findRegions(60, 100, b);
        expect(a.length).toBe(b.length);
        expect(a.length).toBeGreaterThan(0);
        for (let i = 0; i < a.length; i++) {
            expect(a[i].sampleData.isReady()).toBe(true);
            expect(a[i].sampleEnd).toBe(b[i].sampleEnd);
        }
    }, 60_000);
});
