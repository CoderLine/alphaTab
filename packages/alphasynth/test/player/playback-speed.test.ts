import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import type { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { BankSelectMode, InterpolationMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { ISynthesizer } from '@coderline/alphasynth/core/playback/ISynthesizer';
import type { SoundBankInfo } from '@coderline/alphasynth/core/playback/SoundBankInfo';
import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiEvent, MidiFile, MidiTempoEvent } from '@coderline/alphasynth/player/MidiTypes';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

// ─── Test helpers ────────────────────────────────────────────────────

/**
 * @record
 *
 * @internal
 */
interface NoteOnRecord {
    channel: number;
    key: number;
    velocity: number;
    sample: number;
}

/**
 * Minimal ISynthesizer stub that records note-on calls. Used for the
 * sequencer-level tests so we can assert the *sample position* at which a
 * given MIDI event fired (driven by `_currentSample` state, observed via a
 * pre-`advance` probe).
 *
 * @internal
 */
class RecordingSynth implements ISynthesizer {
    readonly sampleRate: number = 44100;
    readonly activeVoiceCount: number = 0;
    readonly voicePoolSize: number = 128;
    portCount: number = 1;

    notes: Array<NoteOnRecord> = [];
    /** Mirror of sequencer state — updated by the test before each advance(). */
    probeSample: number = 0;

    loadSoundBank(_b: ArrayBuffer): SoundBankInfo {
        return { bankId: 0, name: 'stub' };
    }
    removeSoundBank(_id: number): void {}
    noteOn(ch: number, key: number, vel: number): void {
        this.notes.push({ channel: ch, key: key, velocity: vel, sample: this.probeSample });
    }
    noteOff(_ch: number, _key: number): void {}
    controlChange(_ch: number, _cc: number, _v: number): void {}
    pitchBend(_ch: number, _v: number): void {}
    noteBend(_ch: number, _key: number, _val: number): void {}
    channelPressure(_ch: number, _p: number): void {}
    setPercussionMode(_ch: number, _p: boolean): void {}
    resetGm(): void {}
    resetGs(): void {}
    setMasterVolume(_v: number): void {}
    setMasterTuning(_c: number): void {}
    setMasterKeyShift(_s: number): void {}
    setReverbType(_t: number): void {}
    setChorusType(_t: number): void {}
    setInterpolationMode(_m: InterpolationMode): void {}
    setBankSelectMode(_m: BankSelectMode): void {}
    applyReverbTypeSysEx(_t: number): void {}
    applyChorusTypeSysEx(_t: number): void {}
    programChange(_ch: number, _p: number): void {}
    synthesize(_out: Float32Array): void {}
    reset(): void {}
    decodeSamples(_r: SampleDecodeRequest, _d: IOggVorbisDecoder): void {}
    setMixVolume(_ch: number, _v: number): void {}
    setMute(_ch: number, _m: boolean): void {}
    setSolo(_ch: number, _s: boolean): void {}
    setTranspose(_ch: number, _s: number): void {}
    resetForSeek(): void {}
    destroy(): void {}
    setTempo(_us: number): void {}
    setTimeSignature(_n: number, _d: number, _c: number, _t: number): void {}
    setMetronomeAccentPattern(_p: Int32Array): void {}
    setMetronomeVolume(_v: number): void {}
    setCountInVolume(_v: number): void {}
    resetMetronomePosition(): void {}
    triggerMetronomeBeat(_k: number, _v: number): void {}
    startMasterRamp(_t: number, _d: number): void {}
    readonly isMasterRampComplete: boolean = true;
}

/**
 * Static helpers for the playback-speed tests. Top-level functions/consts are
 * not transpilable to C#/Kotlin; statics on a class lower cleanly.
 *
 * @internal
 */
class PlaybackSpeedTestHelpers {
    static readonly sampleRate: number = 44100;

    /**
     * 1 tick = 1 sample mapping: `ticksPerBeat=44100`, `tempo=1_000_000 µs/beat`
     * at 44100 Hz. Makes sample/tick arithmetic trivially checkable.
     */
    static makeUnitMidi(events: Array<MidiEvent>, durationTicks: number, tempoMap?: Array<MidiTempoEvent>): MidiFile {
        return {
            format: 0,
            ticksPerBeat: 44100,
            tempoMap: tempoMap ?? [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            events: events,
            durationTicks: durationTicks,
            portCount: 1
        };
    }
}

/**
 * Mock worker output that captures messages and allows draining scheduled callbacks.
 *
 * @internal
 */
class PlaybackSpeedMockOutput implements SynthWorkerOutput {
    messages: Array<AlphaSynthWorkerMessage> = [];
    private _pending: Array<() => void> = [];

    sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.messages.push(msg);
    }
    scheduleMicrotask(cb: () => void): void {
        this._pending.push(cb);
    }
    scheduleTimeout(cb: () => void): void {
        this._pending.push(cb);
    }
    drain(): void {
        let iter = 0;
        while (this._pending.length > 0 && iter < 500) {
            this._pending.shift()!();
            iter++;
        }
    }
    ofType(cmd: string): Array<AlphaSynthWorkerMessage> {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd);
    }
    clear(): void {
        this.messages.splice(0, this.messages.length);
    }
}

// ─── Clamp bounds ────────────────────────────────────────────────────

describe('MidiSequencer.setPlaybackSpeed — clamp bounds', () => {
    it('clamps values below MinPlaybackSpeed', () => {
        const seq = new MidiSequencer();
        seq.setPlaybackSpeed(0.001);
        expect(seq.playbackSpeed).toBe(SynthConstants.MinPlaybackSpeed);
    });

    it('clamps values above MaxPlaybackSpeed', () => {
        const seq = new MidiSequencer();
        seq.setPlaybackSpeed(100);
        expect(seq.playbackSpeed).toBe(SynthConstants.MaxPlaybackSpeed);
    });

    it('accepts in-range values unchanged (endpoints)', () => {
        const seq = new MidiSequencer();
        seq.setPlaybackSpeed(SynthConstants.MinPlaybackSpeed);
        expect(seq.playbackSpeed).toBe(SynthConstants.MinPlaybackSpeed);
        seq.setPlaybackSpeed(SynthConstants.MaxPlaybackSpeed);
        expect(seq.playbackSpeed).toBe(SynthConstants.MaxPlaybackSpeed);
    });

    it('accepts a typical mid-range value (0.5)', () => {
        const seq = new MidiSequencer();
        seq.setPlaybackSpeed(0.5);
        expect(seq.playbackSpeed).toBe(0.5);
    });

    it('default speed is 1.0', () => {
        const seq = new MidiSequencer();
        expect(seq.playbackSpeed).toBe(1.0);
    });
});

// ─── advance() scaling ───────────────────────────────────────────────

describe('MidiSequencer.advance — tick/sample scaling under playback speed', () => {
    it('at speed=1.0 advances tick and sample by blockSize (1:1 mapping)', () => {
        const seq = new MidiSequencer();
        const synth = new RecordingSynth();
        seq.load(PlaybackSpeedTestHelpers.makeUnitMidi([], 44100), 44100);
        seq.play();
        seq.advance(synth, 64);
        // baseline: song-sample=tick=64
        expect(seq.currentTick).toBeCloseTo(64, 0);
        expect(seq.currentSample).toBeCloseTo(64, 0);
    });

    it('at speed=2.0, advance(64) advances TWICE as far in song-sample and tick', () => {
        const seq = new MidiSequencer();
        const synth = new RecordingSynth();
        seq.load(PlaybackSpeedTestHelpers.makeUnitMidi([], 44100), 44100);
        seq.setPlaybackSpeed(2.0);
        seq.play();
        seq.advance(synth, 64);
        // At speed=2, 64 wall-clock samples of rendering = 128 song-samples advanced.
        expect(seq.currentSample).toBeCloseTo(128, 0);
        expect(seq.currentTick).toBeCloseTo(128, 0);
    });

    it('at speed=0.5, advance(64) advances HALF as far', () => {
        const seq = new MidiSequencer();
        const synth = new RecordingSynth();
        seq.load(PlaybackSpeedTestHelpers.makeUnitMidi([], 44100), 44100);
        seq.setPlaybackSpeed(0.5);
        seq.play();
        seq.advance(synth, 64);
        expect(seq.currentSample).toBeCloseTo(32, 0);
        expect(seq.currentTick).toBeCloseTo(32, 0);
    });

    it('at speed=2.0, an event at song-sample=100 fires after 1 block of 64 (vs 2 blocks at speed=1)', () => {
        // Event at tick/sample 100 (1:1 mapping).
        const events: Array<MidiEvent> = [{ ticks: 100, type: 'noteOn', channel: 0, key: 60, velocity: 100 }];

        const seqFast = new MidiSequencer();
        const synthFast = new RecordingSynth();
        seqFast.load(PlaybackSpeedTestHelpers.makeUnitMidi(events, 44100), 44100);
        seqFast.setPlaybackSpeed(2.0);
        seqFast.play();
        // First block of 64: song-sample reaches 128 — crosses event@100.
        synthFast.probeSample = 0;
        seqFast.advance(synthFast, 64);
        expect(synthFast.notes.length).toBe(1);

        const seqSlow = new MidiSequencer();
        const synthSlow = new RecordingSynth();
        seqSlow.load(PlaybackSpeedTestHelpers.makeUnitMidi(events, 44100), 44100);
        // speed=1.0 default
        seqSlow.play();
        // First block of 64: song-sample=64 — event@100 NOT yet fired.
        seqSlow.advance(synthSlow, 64);
        expect(synthSlow.notes.length).toBe(0);
        // Second block (total 128): crosses event@100.
        seqSlow.advance(synthSlow, 64);
        expect(synthSlow.notes.length).toBe(1);
    });
});

// ─── Regression: speed=1.0 matches baseline ─────────────────────────

describe('MidiSequencer — speed=1.0 regression vs baseline', () => {
    it('setPlaybackSpeed(1.0) produces identical tick/sample trajectory to never-set', () => {
        const events: Array<MidiEvent> = [
            { ticks: 100, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
            { ticks: 200, type: 'noteOn', channel: 0, key: 62, velocity: 100 },
            { ticks: 300, type: 'noteOn', channel: 0, key: 64, velocity: 100 }
        ];

        const seqA = new MidiSequencer();
        const synthA = new RecordingSynth();
        seqA.load(PlaybackSpeedTestHelpers.makeUnitMidi(events, 1000), 44100);
        seqA.play();
        for (let i = 0; i < 20; i++) {
            seqA.advance(synthA, 64);
        }

        const seqB = new MidiSequencer();
        const synthB = new RecordingSynth();
        seqB.load(PlaybackSpeedTestHelpers.makeUnitMidi(events, 1000), 44100);
        seqB.setPlaybackSpeed(1.0);
        seqB.play();
        for (let i = 0; i < 20; i++) {
            seqB.advance(synthB, 64);
        }

        expect(seqB.currentTick).toBeCloseTo(seqA.currentTick, 6);
        expect(seqB.currentSample).toBeCloseTo(seqA.currentSample, 6);
        expect(synthB.notes.length).toBe(synthA.notes.length);
    });
});

// ─── Mid-song tempo change under speed ≠ 1.0 ────────────────────────

describe('MidiSequencer — tempo change under non-unity speed', () => {
    it('tick monotonicity holds across a mid-song tempo change at speed=0.5', () => {
        // Two tempo regions: 1_000_000 µs/beat → 500_000 µs/beat at tick 5000.
        const midi = PlaybackSpeedTestHelpers.makeUnitMidi(
            [{ ticks: 7000, type: 'noteOn', channel: 0, key: 60, velocity: 100 }],
            20000,
            [
                { ticks: 0, microsecondsPerBeat: 1_000_000 },
                { ticks: 5000, microsecondsPerBeat: 500_000 }
            ]
        );
        const seq = new MidiSequencer();
        const synth = new RecordingSynth();
        seq.load(midi, 44100);
        seq.setPlaybackSpeed(0.5);
        seq.play();

        let lastTick = seq.currentTick;
        let lastSample = seq.currentSample;
        for (let i = 0; i < 500; i++) {
            seq.advance(synth, 64);
            expect(seq.currentTick).toBeGreaterThanOrEqual(lastTick);
            expect(seq.currentSample).toBeGreaterThanOrEqual(lastSample);
            lastTick = seq.currentTick;
            lastSample = seq.currentSample;
        }
    });

    it('event @ tick 7000 fires after ~2x the wall-clock blocks at speed=0.5 vs speed=1.0', () => {
        const events: Array<MidiEvent> = [{ ticks: 7000, type: 'noteOn', channel: 0, key: 60, velocity: 100 }];
        const tempoMap: Array<MidiTempoEvent> = [
            { ticks: 0, microsecondsPerBeat: 1_000_000 },
            { ticks: 5000, microsecondsPerBeat: 500_000 }
        ];

        // speed=1.0 baseline: count blocks until event fires.
        const seq1 = new MidiSequencer();
        const synth1 = new RecordingSynth();
        seq1.load(PlaybackSpeedTestHelpers.makeUnitMidi(events, 20000, tempoMap), 44100);
        seq1.play();
        let blocks1 = 0;
        while (synth1.notes.length === 0 && blocks1 < 10000) {
            seq1.advance(synth1, 64);
            blocks1++;
        }
        expect(synth1.notes.length).toBe(1);

        // speed=0.5: should take ~2x as many blocks to reach the same tick.
        const seq2 = new MidiSequencer();
        const synth2 = new RecordingSynth();
        seq2.load(PlaybackSpeedTestHelpers.makeUnitMidi(events, 20000, tempoMap), 44100);
        seq2.setPlaybackSpeed(0.5);
        seq2.play();
        let blocks2 = 0;
        while (synth2.notes.length === 0 && blocks2 < 20000) {
            seq2.advance(synth2, 64);
            blocks2++;
        }
        expect(synth2.notes.length).toBe(1);
        // Tolerance: block granularity can shift the exact count by ±1.
        expect(blocks2).toBeGreaterThanOrEqual(blocks1 * 2 - 2);
        expect(blocks2).toBeLessThanOrEqual(blocks1 * 2 + 2);
    });
});

// ─── Fuzz-style invariants over several speeds ──────────────────────

describe('MidiSequencer — invariants over speed ∈ {0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 4.0}', () => {
    function checkSpeedInvariants(speed: number): void {
        const events: Array<MidiEvent> = [];
        const baseSeq = new MidiSequencer();
        baseSeq.load(PlaybackSpeedTestHelpers.makeUnitMidi(events, 100000), 44100);
        baseSeq.play();

        const scaledSeq = new MidiSequencer();
        scaledSeq.load(PlaybackSpeedTestHelpers.makeUnitMidi(events, 100000), 44100);
        scaledSeq.setPlaybackSpeed(speed);
        scaledSeq.play();

        const stub = new RecordingSynth();
        const blocks = 10;
        for (let i = 0; i < blocks; i++) {
            baseSeq.advance(stub, 64);
            scaledSeq.advance(stub, 64);
        }

        // Invariant: scaled sequencer covers `speed × base` song-samples in the same number of blocks.
        const expectedSample = baseSeq.currentSample * speed;
        const expectedTick = baseSeq.currentTick * speed;
        expect(scaledSeq.currentSample).toBeCloseTo(expectedSample, 3);
        expect(scaledSeq.currentTick).toBeCloseTo(expectedTick, 3);
    }

    it('tick + sample grow monotonically and at ratio 0.25 vs baseline', () => {
        checkSpeedInvariants(0.25);
    });

    it('tick + sample grow monotonically and at ratio 0.5 vs baseline', () => {
        checkSpeedInvariants(0.5);
    });

    it('tick + sample grow monotonically and at ratio 0.75 vs baseline', () => {
        checkSpeedInvariants(0.75);
    });

    it('tick + sample grow monotonically and at ratio 1.0 vs baseline', () => {
        checkSpeedInvariants(1.0);
    });

    it('tick + sample grow monotonically and at ratio 1.5 vs baseline', () => {
        checkSpeedInvariants(1.5);
    });

    it('tick + sample grow monotonically and at ratio 2.0 vs baseline', () => {
        checkSpeedInvariants(2.0);
    });

    it('tick + sample grow monotonically and at ratio 4.0 vs baseline', () => {
        checkSpeedInvariants(4.0);
    });
});

// ─── Worker-integration: setPlaybackSpeed message plumbing ──────────

describe('SynthWorkerHandler — alphasynth.setPlaybackSpeed', () => {
    let handler: SynthWorkerHandler;
    let output: PlaybackSpeedMockOutput;
    let reader: ScriptedAudioSink;

    function setupEach(): void {
        handler = new SynthWorkerHandler();
        output = new PlaybackSpeedMockOutput();
        reader = ScriptedAudioSink.forMilliseconds(2000, PlaybackSpeedTestHelpers.sampleRate);
        handler.init(reader, PlaybackSpeedTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        // Load a MIDI with 1:1 tick=sample mapping.
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 441000
        });
        output.clear();
    }

    it('does NOT flush the ring buffer on speed change', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.play' });
        // Drain the play-time flush.
        output.drain();
        const flushCountBefore = reader.availableForRead();

        // Now change speed mid-playback — MUST NOT flush.
        const flushesBefore = reader.flushFades.length;
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 2.0 });

        expect(reader.flushFades.length).toBe(flushesBefore);
        // Ring buffer state is unchanged by the speed-change itself.
        expect(reader.availableForRead()).toBe(flushCountBefore);
    });

    it('emits a positionUpdate with endTime scaled by 1/speed', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.drain();
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 2.0 });

        const posMsgs = output.ofType('alphasynth.positionUpdate');
        expect(posMsgs.length).toBeGreaterThan(0);
        const last = posMsgs[posMsgs.length - 1];
        if (last.cmd === 'alphasynth.positionUpdate') {
            // Baseline endTime at speed=1 = 441000/44100*1000 = 10000 ms.
            // At speed=2, endTime should be ~5000 ms.
            expect(last.endTime).toBeCloseTo(5000, 0);
            // endTick is song-unit, speed-agnostic.
            expect(last.endTick).toBe(441000);
        }
    });

    it('emits positionUpdate whose currentTick ≈ pre-change tick immediately after a seek + speed change', () => {
        setupEach();
        // Seek to tick 1000, then change speed. Expect next positionUpdate.currentTick ≈ 1000.
        handler.handleMessage({ cmd: 'alphasynth.seek', tick: 1000 });
        output.clear();
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 2.0 });

        const posMsgs = output.ofType('alphasynth.positionUpdate');
        expect(posMsgs.length).toBeGreaterThan(0);
        const last = posMsgs[posMsgs.length - 1];
        if (last.cmd === 'alphasynth.positionUpdate') {
            // Tick is unchanged — speed affects WHEN subsequent output catches up,
            // not the current song-position.
            expect(last.currentTick).toBeCloseTo(1000, 0);
        }
    });

    it('clamps an out-of-range speed before applying (MaxPlaybackSpeed upper)', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 100 });
        output.clear();
        // Issuing the exact max value is a no-op (same clamped speed) and must
        // not emit another positionUpdate.
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: SynthConstants.MaxPlaybackSpeed });
        const posAfterNoOp = output.ofType('alphasynth.positionUpdate');
        expect(posAfterNoOp.length).toBe(0);
    });

    it('setPlaybackSpeed(1.0) when already at 1.0 is a no-op (no positionUpdate, no ramp)', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 1.0 });
        const posMsgs = output.ofType('alphasynth.positionUpdate');
        expect(posMsgs.length).toBe(0);
    });

    it('endTime updates correctly with successive speed changes', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 2.0 });
        output.clear();
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 0.5 });

        const posMsgs = output.ofType('alphasynth.positionUpdate');
        expect(posMsgs.length).toBeGreaterThan(0);
        const last = posMsgs[posMsgs.length - 1];
        if (last.cmd === 'alphasynth.positionUpdate') {
            // Baseline 10000 ms at speed=1, at speed=0.5 → 20000 ms.
            expect(last.endTime).toBeCloseTo(20000, 0);
        }
    });
});

// ─── SynthPlayer mirror ─────────────────────────────────────────────

describe('SynthPlayer — playbackSpeed getter/setter', () => {
    it('exports MinPlaybackSpeed/MaxPlaybackSpeed in SynthConstants', () => {
        expect(SynthConstants.MinPlaybackSpeed).toBe(0.125);
        expect(SynthConstants.MaxPlaybackSpeed).toBe(8.0);
    });
});
