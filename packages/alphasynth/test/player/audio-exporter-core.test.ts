import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import type { BackingTrackSyncPoint } from '@coderline/alphasynth/player/BackingTrackSyncPoint';
import type { MidiEvent, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * Integration tests for AudioExporterCore — the sync rendering core behind
 * both WavExporter and the worker-dispatched AudioExporter.
 */

/**
 * @record
 *
 * @internal
 */
interface AudioExporterCoreMidiFixture {
    events: Array<MidiEvent>;
    tempoMap: Array<MidiTempoEvent>;
    timeSigMap: Array<MidiTimeSigEvent>;
    ticksPerBeat: number;
    durationTicks: number;
}

/**
 * @internal
 */
class AudioExporterCoreTestHelpers {
    static readonly sampleRate: number = 44100;

    static loadSonivox(): ArrayBuffer {
        return TestData.loadArrayBuffer('test-data/core/sonivox.sf2');
    }

    static defaultOptions(): AudioExportOptions {
        return {
            sampleRate: AudioExporterCoreTestHelpers.sampleRate,
            masterVolume: 16383,
            metronomeVolume: 0,
            channelVolume: new Map<number, number>(),
            channelProgram: new Map<number, number>(),
            channelPan: new Map<number, number>(),
            channelTransposition: new Map<number, number>(),
            playbackRange: null,
            portCount: 1,
            soundFontBuffers: [],
            playbackSpeed: 1.0,
            reverbType: 0,
            chorusType: 0,
            masterTuning: 0,
            bankSelectMode: BankSelectMode.Gs,
            syncPoints: []
        };
    }

    /**
     * Builds a minimal MIDI: a single C3 (key 48) note at tick 0 sustained for
     * the full duration. ticksPerBeat=480 + 120 BPM (500_000 µs/beat) → 1 beat
     * = 22050 samples at 44.1 kHz; durationTicks=960 → 2 beats → 44100 samples.
     */
    static makeOneNoteMidi(): AudioExporterCoreMidiFixture {
        const events: Array<MidiEvent> = [
            { ticks: 0, type: 'noteOn', channel: 0, key: 48, velocity: 100 },
            { ticks: 960, type: 'noteOff', channel: 0, key: 48 }
        ];
        const tempoMap: Array<MidiTempoEvent> = [{ ticks: 0, microsecondsPerBeat: 500_000 }];
        const timeSigMap: Array<MidiTimeSigEvent> = [{ ticks: 0, numerator: 4, denominatorPow: 2 }];
        return { events, tempoMap, timeSigMap, ticksPerBeat: 480, durationTicks: 960 };
    }

    static rmsOf(samples: Float32Array): number {
        let s = 0;
        for (let i = 0; i < samples.length; i++) {
            s += samples[i] * samples[i];
        }
        return Math.sqrt(s / samples.length);
    }

    /**
     * Renders the full output of an AudioExporterCore to one interleaved
     * Float32Array so tests can assert on total length.
     */
    static renderAll(core: AudioExporterCore): Float32Array {
        const parts: Array<Float32Array> = [];
        let total = 0;
        while (true) {
            const c = core.render(AudioExporterCoreTestHelpers.sampleRate);
            if (c === null) {
                break;
            }
            parts.push(c.samples);
            total += c.samples.length;
        }
        const out = new Float32Array(total);
        let p = 0;
        for (const part of parts) {
            out.set(part, p);
            p += part.length;
        }
        return out;
    }
}

describe('AudioExporterCore — happy path', () => {
    let sf2: ArrayBuffer;
    let loaded = false;

    function ensureLoaded(): void {
        if (loaded) {
            return;
        }
        loaded = true;
        sf2 = AudioExporterCoreTestHelpers.loadSonivox();
    }

    it('renders a non-empty chunk sequence terminated by null', () => {
        ensureLoaded();
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const core = new AudioExporterCore(AudioExporterCoreTestHelpers.defaultOptions(), null);
        core.loadSoundBanks([sf2.slice(0)]);
        core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        core.applyOptions();

        const chunks: Array<Float32Array> = [];
        let calls = 0;
        let lastEndTick = -1;
        for (;;) {
            calls++;
            if (calls > 100) {
                throw new Error('runaway render loop');
            }
            const chunk = core.render(AudioExporterCoreTestHelpers.sampleRate * 2); // 2-second chunks
            if (chunk === null) {
                break;
            }
            chunks.push(chunk.samples);
            // endTick is constant across chunks
            if (lastEndTick < 0) {
                lastEndTick = chunk.endTick;
            } else {
                expect(chunk.endTick).toBe(lastEndTick);
            }
        }

        expect(chunks.length).toBeGreaterThan(0);
        expect(lastEndTick).toBe(960);

        // Total rendered samples ~ durationSamples (44100 at 44.1 kHz), rounded
        // up to a full 64-sample block multiple. We accept a small tolerance
        // for the SF2 release tail — the sequencer stops advancing when it
        // hits durationSamples but the scheduled tail block(s) are still
        // produced.
        let total = 0;
        for (const c of chunks) {
            total += c.length;
        }
        const frames = total / 2;
        // 2 beats at 500 000 µs/beat = 1 second = 44100 frames; allow a
        // block of over-render (64 frames).
        expect(frames).toBeGreaterThanOrEqual(AudioExporterCoreTestHelpers.sampleRate);
        expect(frames).toBeLessThanOrEqual(AudioExporterCoreTestHelpers.sampleRate + 128);
        core.destroy();
    });

    it('first chunk currentTick/currentTimeMs start at 0', () => {
        ensureLoaded();
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const core = new AudioExporterCore(AudioExporterCoreTestHelpers.defaultOptions(), null);
        core.loadSoundBanks([sf2.slice(0)]);
        core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        core.applyOptions();

        const chunk = core.render(AudioExporterCoreTestHelpers.sampleRate);
        expect(chunk).not.toBeNull();
        expect(chunk!.currentTick).toBe(0);
        expect(chunk!.currentTimeMs).toBe(0);
        // 1 second of song → 1000 ms total
        expect(chunk!.endTimeMs).toBeCloseTo(1000, 0);
        core.destroy();
    });

    it('starts at the master volume of the options', () => {
        ensureLoaded();
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const chunks: Array<Float32Array> = [];
        for (const masterVolume of [16383, 16383 * 2]) {
            const options = AudioExporterCoreTestHelpers.defaultOptions();
            options.masterVolume = masterVolume;
            const core = new AudioExporterCore(options, null);
            core.loadSoundBanks([sf2.slice(0)]);
            core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
            core.applyOptions();
            chunks.push(core.render(1024)!.samples);
            core.destroy();
        }
        let peak = 0;
        for (let i = 0; i < 128; i++) {
            peak = Math.max(peak, Math.abs(chunks[0][i]));
            expect(chunks[1][i]).toBeCloseTo(chunks[0][i] * 2, 8);
        }
        expect(peak).toBeGreaterThan(0);
    });

    it('playback range seeks to startTick and clamps endTick', () => {
        ensureLoaded();
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const options = AudioExporterCoreTestHelpers.defaultOptions();
        // Render only the second beat (ticks 480..960 → samples 22050..44100).
        options.playbackRange = { startTick: 480, endTick: 960 };

        const core = new AudioExporterCore(options, null);
        core.loadSoundBanks([sf2.slice(0)]);
        core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        core.applyOptions();

        const chunk = core.render(AudioExporterCoreTestHelpers.sampleRate * 2);
        expect(chunk).not.toBeNull();
        // First chunk starts at the range startTick.
        expect(chunk!.currentTick).toBe(480);

        // Drive to completion: total rendered frames ~ half the song (22050).
        let total = chunk!.samples.length;
        for (;;) {
            const next = core.render(AudioExporterCoreTestHelpers.sampleRate * 2);
            if (next === null) {
                break;
            }
            total += next.samples.length;
        }
        const frames = total / 2;
        // 1 beat ≈ 22050 frames; allow one block of over-render.
        expect(frames).toBeGreaterThanOrEqual(22050);
        expect(frames).toBeLessThanOrEqual(22050 + 128);
        core.destroy();
    });

    it('silencing a channel via channelVolume drops RMS relative to the control', () => {
        ensureLoaded();
        // Two-note MIDI on channels 0 and 1 to make the per-channel mute
        // measurable — if we muted the only sounding channel, RMS would be 0
        // for the silenced run (trivially less than control) which passes any
        // threshold. Comparing a mute-one-of-two render against control gives
        // a real amplitude drop proportional to that channel's contribution.
        const events: Array<MidiEvent> = [
            { ticks: 0, type: 'noteOn', channel: 0, key: 48, velocity: 100 },
            { ticks: 0, type: 'noteOn', channel: 1, key: 55, velocity: 100 },
            { ticks: 960, type: 'noteOff', channel: 0, key: 48 },
            { ticks: 960, type: 'noteOff', channel: 1, key: 55 }
        ];
        const tempoMap: Array<MidiTempoEvent> = [{ ticks: 0, microsecondsPerBeat: 500_000 }];
        const timeSigMap: Array<MidiTimeSigEvent> = [{ ticks: 0, numerator: 4, denominatorPow: 2 }];

        const renderOnce = (silence0: boolean): Float32Array => {
            const options = AudioExporterCoreTestHelpers.defaultOptions();
            if (silence0) {
                options.channelVolume.set(0, 0);
            }
            const core = new AudioExporterCore(options, null);
            core.loadSoundBanks([sf2.slice(0)]);
            core.loadMidi(events, tempoMap, timeSigMap, 480, 960);
            core.applyOptions();
            const parts: Array<Float32Array> = [];
            let total = 0;
            for (;;) {
                const c = core.render(AudioExporterCoreTestHelpers.sampleRate);
                if (c === null) {
                    break;
                }
                parts.push(c.samples);
                total += c.samples.length;
            }
            core.destroy();
            const out = new Float32Array(total);
            let p = 0;
            for (const part of parts) {
                out.set(part, p);
                p += part.length;
            }
            return out;
        };

        const control = renderOnce(false);
        const silenced = renderOnce(true);
        const rmsControl = AudioExporterCoreTestHelpers.rmsOf(control);
        const rmsSilenced = AudioExporterCoreTestHelpers.rmsOf(silenced);

        // Silencing one of two simultaneously-sounding channels should drop
        // RMS noticeably. Exact ratio depends on the note choices; we only
        // assert a clearly detectable reduction.
        expect(rmsControl).toBeGreaterThan(0);
        expect(rmsSilenced).toBeGreaterThan(0);
        expect(rmsSilenced).toBeLessThan(rmsControl * 0.85);
    });
});

describe('AudioExporterCore — behavioural guards', () => {
    let sf2: ArrayBuffer;
    let loaded = false;

    function ensureLoaded(): void {
        if (loaded) {
            return;
        }
        loaded = true;
        sf2 = AudioExporterCoreTestHelpers.loadSonivox();
    }

    it('render after destroy returns null', () => {
        ensureLoaded();
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const core = new AudioExporterCore(AudioExporterCoreTestHelpers.defaultOptions(), null);
        core.loadSoundBanks([sf2.slice(0)]);
        core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        core.applyOptions();
        core.destroy();
        expect(core.render(1000)).toBeNull();
        expect(core.isFinished).toBe(true);
    });

    it('samples are interleaved stereo — length is even', () => {
        ensureLoaded();
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const core = new AudioExporterCore(AudioExporterCoreTestHelpers.defaultOptions(), null);
        core.loadSoundBanks([sf2.slice(0)]);
        core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        core.applyOptions();

        const chunk = core.render(441); // ~10ms
        expect(chunk).not.toBeNull();
        expect(chunk!.samples.length % 2).toBe(0);
        core.destroy();
    });
});

// ─── playbackSpeed rendering ─────────────────────────────

describe('AudioExporterCore — playbackSpeed rendering', () => {
    let sf2: ArrayBuffer;
    let loaded = false;

    function ensureLoaded(): void {
        if (loaded) {
            return;
        }
        loaded = true;
        sf2 = AudioExporterCoreTestHelpers.loadSonivox();
    }

    it('speed=1.0 is identical to pre-change baseline (regression)', () => {
        ensureLoaded();
        // makeOneNoteMidi is 2 beats at 120 BPM = 1 second of native audio =
        // 44100 frames. First test in the suite ("renders a non-empty chunk
        // sequence") already pins this to `[SAMPLE_RATE, SAMPLE_RATE + 128]`.
        // Pin it again under the explicit `playbackSpeed: 1.0` option so the
        // playbackSpeed wiring doesn't silently drift unscaled output.
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const core = new AudioExporterCore(AudioExporterCoreTestHelpers.defaultOptions(), null);
        core.loadSoundBanks([sf2.slice(0)]);
        core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        core.applyOptions();
        const samples = AudioExporterCoreTestHelpers.renderAll(core);
        const frames = samples.length / 2;
        expect(frames).toBeGreaterThanOrEqual(AudioExporterCoreTestHelpers.sampleRate);
        expect(frames).toBeLessThanOrEqual(AudioExporterCoreTestHelpers.sampleRate + 128);
        core.destroy();
    });

    it('speed=1.5 produces ≈ native_duration / 1.5 output samples', () => {
        ensureLoaded();
        // Independent pen-and-paper anchor: 1s native → 1/1.5 s output ≈
        // 29400 frames (44100 / 1.5 = 29400.00). Allow one block of
        // over-render tolerance matching the chunk-boundary convention.
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const options = AudioExporterCoreTestHelpers.defaultOptions();
        options.playbackSpeed = 1.5;
        const core = new AudioExporterCore(options, null);
        core.loadSoundBanks([sf2.slice(0)]);
        core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        core.applyOptions();
        const samples = AudioExporterCoreTestHelpers.renderAll(core);
        const frames = samples.length / 2;
        const expected = AudioExporterCoreTestHelpers.sampleRate / 1.5; // 29400
        expect(frames).toBeGreaterThanOrEqual(Math.floor(expected));
        expect(frames).toBeLessThanOrEqual(Math.ceil(expected) + 128);
        // Also check that it's NOT the unscaled native duration — guards
        // against the "forgot to apply speed" silent failure mode.
        expect(frames).toBeLessThan(AudioExporterCoreTestHelpers.sampleRate - 1000);
        core.destroy();
    });

    it('speed=0.5 produces ≈ native_duration × 2 output samples', () => {
        ensureLoaded();
        // Inverse direction: 1s native at half speed → 2s output = 88200
        // frames. Tests the speed < 1 branch of advance().
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const options = AudioExporterCoreTestHelpers.defaultOptions();
        options.playbackSpeed = 0.5;
        const core = new AudioExporterCore(options, null);
        core.loadSoundBanks([sf2.slice(0)]);
        core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        core.applyOptions();
        const samples = AudioExporterCoreTestHelpers.renderAll(core);
        const frames = samples.length / 2;
        const expected = AudioExporterCoreTestHelpers.sampleRate / 0.5; // 88200
        expect(frames).toBeGreaterThanOrEqual(Math.floor(expected));
        expect(frames).toBeLessThanOrEqual(Math.ceil(expected) + 128);
        core.destroy();
    });

    it('speed=1.5 with a playback range: output scales the range only', () => {
        ensureLoaded();
        // Half-song range at 1.5× speed. Native half = 22050 frames; at 1.5×,
        // output ≈ 22050 / 1.5 = 14700 frames. Hand-calc anchor.
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const options = AudioExporterCoreTestHelpers.defaultOptions();
        options.playbackSpeed = 1.5;
        options.playbackRange = { startTick: 480, endTick: 960 }; // second beat
        const core = new AudioExporterCore(options, null);
        core.loadSoundBanks([sf2.slice(0)]);
        core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        core.applyOptions();
        const samples = AudioExporterCoreTestHelpers.renderAll(core);
        const frames = samples.length / 2;
        const expected = AudioExporterCoreTestHelpers.sampleRate / 2 / 1.5; // 14700
        expect(frames).toBeGreaterThanOrEqual(Math.floor(expected) - 64);
        expect(frames).toBeLessThanOrEqual(Math.ceil(expected) + 128);
        core.destroy();
    });

    it('masterTuning option shifts the rendered pitch', () => {
        ensureLoaded();
        // End-to-end wiring check for the reverbType / chorusType /
        // masterTuning fields added to AudioExportOptions. Tests masterTuning
        // because it is the easiest of the three to verify deterministically:
        // shifting the tuning changes the per-sample output directly, whereas
        // reverb/chorus depend on internal LFO phase and tail length.
        //
        // Method: render the same one-note MIDI with `masterTuning=0` and
        // `masterTuning=1200` (one octave up). A one-octave shift doubles
        // the fundamental frequency, so the two outputs cannot be
        // sample-identical. The dominant zero-crossing count in the first
        // ~100 ms of sound should also roughly double — a cheap,
        // implementation-independent spectral sanity check.
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();

        const renderWithTuning = (cents: number): Float32Array => {
            const opts = AudioExporterCoreTestHelpers.defaultOptions();
            opts.masterTuning = cents;
            const core = new AudioExporterCore(opts, null);
            core.loadSoundBanks([sf2.slice(0)]);
            core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
            core.applyOptions();
            return AudioExporterCoreTestHelpers.renderAll(core);
        };

        const baseline = renderWithTuning(0);
        const octaveUp = renderWithTuning(1200);

        // Both buffers must have audible content.
        expect(AudioExporterCoreTestHelpers.rmsOf(baseline)).toBeGreaterThan(0);
        expect(AudioExporterCoreTestHelpers.rmsOf(octaveUp)).toBeGreaterThan(0);

        // The two outputs must differ — a silently-ignored masterTuning field
        // would produce identical buffers.
        let differingSamples = 0;
        const shared = Math.min(baseline.length, octaveUp.length);
        for (let i = 0; i < shared; i++) {
            if (baseline[i] !== octaveUp[i]) {
                differingSamples++;
            }
        }
        expect(differingSamples).toBeGreaterThan(shared / 2);

        // Zero-crossing count on the left channel of the first 100 ms.
        const zcCount = (buf: Float32Array, frames: number): number => {
            let prev = buf[0];
            let crossings = 0;
            for (let i = 1; i < frames; i++) {
                const cur = buf[i * 2];
                if ((prev >= 0 && cur < 0) || (prev < 0 && cur >= 0)) {
                    crossings++;
                }
                prev = cur;
            }
            return crossings;
        };
        const windowFrames = Math.min(4410, baseline.length / 2, octaveUp.length / 2);
        const zcBaseline = zcCount(baseline, windowFrames);
        const zcOctaveUp = zcCount(octaveUp, windowFrames);

        // +1200 cents = 2× fundamental frequency, so zero-crossings should
        // roughly double. Allow a wide tolerance (1.4×–2.6×) — the exact
        // ratio depends on the patch's harmonic content, not just the
        // fundamental.
        expect(zcOctaveUp).toBeGreaterThan(zcBaseline * 1.4);
        expect(zcOctaveUp).toBeLessThan(zcBaseline * 2.6);
    });

    it('speed=1.5 chunk currentTick / currentTimeMs report the START song-position', () => {
        ensureLoaded();
        // Convention: `currentTick` / `currentTimeMs` of a chunk are
        // the song-position at render entry. At speed=1.5 the song advances
        // faster per output sample, so the second chunk's start tick should
        // be farther along than at speed=1.0.
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const optionsFast = AudioExporterCoreTestHelpers.defaultOptions();
        optionsFast.playbackSpeed = 1.5;
        const fast = new AudioExporterCore(optionsFast, null);
        fast.loadSoundBanks([sf2.slice(0)]);
        fast.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        fast.applyOptions();
        const a1 = fast.render(4410); // 100ms of output
        const a2 = fast.render(4410);
        expect(a1).not.toBeNull();
        expect(a2).not.toBeNull();
        // First chunk always starts at tick 0.
        expect(a1!.currentTick).toBe(0);
        // Second chunk starts after 100ms of output = 150ms of song at 1.5×.
        // 150ms / 500 000 µs per beat × 480 TPQ = 144 ticks.
        expect(a2!.currentTick).toBeGreaterThanOrEqual(140);
        expect(a2!.currentTick).toBeLessThanOrEqual(150);
        fast.destroy();
    });
});

describe('AudioExporterCore — sync points and chunk end tick', () => {
    function core(syncPoints: Array<BackingTrackSyncPoint>): AudioExporterCore {
        const options = AudioExporterCoreTestHelpers.defaultOptions();
        options.syncPoints = syncPoints;
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const c = new AudioExporterCore(options, null);
        c.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        c.applyOptions();
        return c;
    }

    /** The 2-beat song (1000 ms at 120 BPM) plays over 2000 ms of backing track (60 BPM). */
    const slowBacking: Array<BackingTrackSyncPoint> = [
        {
            synthTick: 0,
            synthTime: 0,
            synthBpm: 120,
            syncTime: 0,
            syncBpm: 60,
            masterBarIndex: 0,
            masterBarOccurence: 0
        },
        {
            synthTick: 960,
            synthTime: 1000,
            synthBpm: 120,
            syncTime: 2000,
            syncBpm: 60,
            masterBarIndex: 1,
            masterBarOccurence: 0
        }
    ];

    it('stretches the export to the backing-track duration', () => {
        const c = core(slowBacking);
        const all = AudioExporterCoreTestHelpers.renderAll(c);
        // 2000 ms at 44.1 kHz = 88200 frames, plus at most one 64-frame block.
        expect(all.length / 2).toBeGreaterThanOrEqual(88200);
        expect(all.length / 2).toBeLessThanOrEqual(88200 + 64);
        c.destroy();
    });

    it('reports backing-track times and the song tick that belongs to them', () => {
        const c = core(slowBacking);
        const first = c.render(4410);
        const second = c.render(4410);
        expect(first!.currentTimeMs).toBe(0);
        // 4410 frames round up to 69 blocks of 64 = 4416 frames (100.136 ms); half of that is song time: ~48 ticks (480 tpb, 500 ms per beat).
        expect(second!.currentTimeMs).toBeCloseTo((4416 / 44100) * 1000, 6);
        expect(second!.currentTick).toBeGreaterThanOrEqual(47);
        expect(second!.currentTick).toBeLessThanOrEqual(49);
        expect(second!.endTimeMs).toBeCloseTo(2000, 6);
        c.destroy();
    });

    it('reports the song end, not the range end, when a playback range is set', () => {
        const options = AudioExporterCoreTestHelpers.defaultOptions();
        options.playbackRange = { startTick: 0, endTick: 480 };
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const c = new AudioExporterCore(options, null);
        c.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        c.applyOptions();
        const chunk = c.render(4410);
        expect(chunk!.endTick).toBe(960);
        expect(chunk!.endTimeMs).toBeCloseTo(1000, 6);
        c.destroy();
    });

    it('reports the whole song and backing track end with a playback range and sync points', () => {
        const options = AudioExporterCoreTestHelpers.defaultOptions();
        options.syncPoints = slowBacking;
        options.playbackRange = { startTick: 0, endTick: 480 };
        const midi = AudioExporterCoreTestHelpers.makeOneNoteMidi();
        const c = new AudioExporterCore(options, null);
        c.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        c.applyOptions();
        const chunk = c.render(4410);
        expect(chunk!.endTick).toBe(960);
        expect(chunk!.endTimeMs).toBeCloseTo(2000, 6);
        c.destroy();
    });

    it('without sync points the export keeps the sheet timing', () => {
        const c = core([]);
        const all = AudioExporterCoreTestHelpers.renderAll(c);
        expect(all.length / 2).toBeLessThanOrEqual(44100 + 64);
        c.destroy();
    });

    it('extends the end past the last sync point by the remaining ticks at its tempo', () => {
        const c = core([
            {
                synthTick: 0,
                synthTime: 0,
                synthBpm: 120,
                syncTime: 0,
                syncBpm: 60,
                masterBarIndex: 0,
                masterBarOccurence: 0
            },
            {
                synthTick: 480,
                synthTime: 500,
                synthBpm: 120,
                syncTime: 1000,
                syncBpm: 30,
                masterBarIndex: 1,
                masterBarOccurence: 0
            }
        ]);
        const chunk = c.render(4410);
        // 1000 ms + 480 remaining ticks (1 beat) at 30 BPM = 1000 + 2000 ms.
        expect(chunk!.endTimeMs).toBeCloseTo(3000, 6);
        c.destroy();
    });

    it('chunks carry the tick after the chunk in nextTick', () => {
        const c = core([]);
        const first = c.render(4410);
        const second = c.render(4410);
        // 100 ms at 120 BPM and 480 tpb = 96 ticks (within one 64-frame block of rounding).
        expect(first!.currentTick).toBe(0);
        expect(first!.nextTick).toBeGreaterThanOrEqual(95);
        expect(first!.nextTick).toBeLessThanOrEqual(98);
        expect(second!.currentTick).toBe(first!.nextTick);
        c.destroy();
    });
});
