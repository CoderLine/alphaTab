import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import type { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { BankSelectMode, InterpolationMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { ISynthesizer } from '@coderline/alphasynth/core/playback/ISynthesizer';
import type { SoundBankInfo } from '@coderline/alphasynth/core/playback/SoundBankInfo';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiEvent, MidiFile, MidiTempoEvent } from '@coderline/alphasynth/player/MidiTypes';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * @record
 *
 * @internal
 */
interface TempoUpdate {
    microsecondsPerQuarterNote: number;
}

/**
 * @record
 *
 * @internal
 */
interface TimeSigUpdate {
    numerator: number;
    denominatorExp: number;
}

/**
 * @record
 *
 * @internal
 */
interface ControlChangeRecord {
    channel: number;
    cc: number;
    value: number;
}

/**
 * @record
 *
 * @internal
 */
interface ProgramChangeRecord {
    channel: number;
    program: number;
}

/**
 * @record
 *
 * @internal
 */
interface NoteBendRecord {
    channel: number;
    key: number;
    value: number;
}

/**
 * Field-wise checks of the recorded calls (`toEqual` on an object literal has no record type to lower to).
 * @internal
 */
class SeqRecordAssert {
    static cc(r: ControlChangeRecord, channel: number, cc: number, value: number): void {
        expect(r.channel).toBe(channel);
        expect(r.cc).toBe(cc);
        expect(r.value).toBe(value);
    }

    static program(r: ProgramChangeRecord, channel: number, program: number): void {
        expect(r.channel).toBe(channel);
        expect(r.program).toBe(program);
    }

    static noteBend(r: NoteBendRecord, channel: number, key: number, value: number): void {
        expect(r.channel).toBe(channel);
        expect(r.key).toBe(key);
        expect(r.value).toBe(value);
    }
}

/**
 * Stub ISynthesizer that records calls to setTempo and setTimeSignature.
 * All other methods are no-ops.
 *
 * @internal
 */
class StubSynth implements ISynthesizer {
    readonly sampleRate: number = 44100;
    readonly activeVoiceCount: number = 0;
    readonly voicePoolSize: number = 128;
    portCount: number = 1;

    tempoUpdates: Array<TempoUpdate> = [];
    timeSigUpdates: Array<TimeSigUpdate> = [];
    controlChangeRecords: Array<ControlChangeRecord> = [];
    programChangeRecords: Array<ProgramChangeRecord> = [];
    noteBendRecords: Array<NoteBendRecord> = [];
    resetForSeekCount: number = 0;

    loadSoundBank(_buffer: ArrayBuffer): SoundBankInfo {
        return { bankId: 0, name: 'stub' };
    }
    removeSoundBank(_bankId: number): void {
        /* no-op */
    }
    noteOn(_ch: number, _key: number, _vel: number): void {
        /* no-op */
    }
    noteOff(_ch: number, _key: number): void {
        /* no-op */
    }
    controlChange(ch: number, cc: number, val: number): void {
        this.controlChangeRecords.push({ channel: ch, cc: cc, value: val });
    }
    pitchBend(_ch: number, _val: number): void {
        /* no-op */
    }
    noteBend(ch: number, key: number, val: number): void {
        this.noteBendRecords.push({ channel: ch, key: key, value: val });
    }
    channelPressure(_ch: number, _pressure: number): void {
        /* no-op */
    }
    setPercussionMode(_ch: number, _isPercussion: boolean): void {
        /* no-op */
    }
    resetGm(): void {
        /* no-op */
    }
    resetGs(): void {
        /* no-op */
    }
    setMasterVolume(_volume: number): void {
        /* no-op */
    }
    setMasterTuning(_cents: number): void {
        /* no-op */
    }
    setMasterKeyShift(_semitones: number): void {
        /* no-op */
    }
    setReverbType(_type: number): void {
        /* no-op */
    }
    setInterpolationMode(_mode: InterpolationMode): void {
        /* no-op */
    }
    setBankSelectMode(_mode: BankSelectMode): void {
        /* no-op */
    }
    setChorusType(_type: number): void {
        /* no-op */
    }
    applyReverbTypeSysEx(_type: number): void {
        /* no-op */
    }
    applyChorusTypeSysEx(_type: number): void {
        /* no-op */
    }
    programChange(ch: number, prog: number): void {
        this.programChangeRecords.push({ channel: ch, program: prog });
    }
    synthesize(_output: Float32Array): void {
        /* no-op */
    }
    reset(): void {
        /* no-op */
    }
    decodeSamples(_req: SampleDecodeRequest, _dec: IOggVorbisDecoder): void {
        /* no-op */
    }
    setMixVolume(_ch: number, _vol: number): void {
        /* no-op */
    }
    setMute(_ch: number, _muted: boolean): void {
        /* no-op */
    }
    setSolo(_ch: number, _solo: boolean): void {
        /* no-op */
    }
    setTranspose(_ch: number, _semitones: number): void {
        /* no-op */
    }
    resetForSeek(): void {
        this.resetForSeekCount++;
    }
    destroy(): void {
        /* no-op */
    }
    setTempo(microsecondsPerQuarterNote: number): void {
        this.tempoUpdates.push({ microsecondsPerQuarterNote });
    }
    setTimeSignature(
        numerator: number,
        denominatorExp: number,
        _clocksPerClick: number,
        _thirtySecondNotesPerQuarter: number
    ): void {
        this.timeSigUpdates.push({ numerator, denominatorExp });
    }
    setMetronomeAccentPattern(_pattern: Int32Array): void {
        /* no-op */
    }
    setMetronomeVolume(_volume: number): void {
        /* no-op */
    }
    setCountInVolume(_volume: number): void {
        /* no-op */
    }
    resetMetronomePosition(): void {
        /* no-op */
    }
    triggerMetronomeBeat(_key: number, _velocity: number): void {
        /* no-op */
    }
    startMasterRamp(_target: number, _durationSamples: number): void {
        /* no-op */
    }
    readonly isMasterRampComplete: boolean = true;
}

/**
 * Static helpers for the MidiSequencer tests. Top-level functions are not
 * transpilable to C#/Kotlin; statics on a class lower cleanly.
 *
 * @internal
 */
class MidiSequencerTestHelpers {
    /**
     * Creates a MidiFile for unit tests with 1 tick = 1 sample mapping.
     * Uses ticksPerBeat=44100 and tempo=1_000_000 µs/beat so that at 44100 Hz
     * sample rate, the conversion is exactly 1:1 (tick N = sample N).
     */
    static makeUnitTestMidi(
        events: Array<MidiEvent>,
        durationTicks: number,
        tempoMap?: Array<MidiTempoEvent>
    ): MidiFile {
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

    /**
     * Creates a MidiFile for integration tests at 120 BPM / PPQ 480.
     * At 44100 Hz: 1 beat = 480 ticks = 22050 samples.
     */
    static makeIntegrationMidi(events: Array<MidiEvent>, durationTicks: number): MidiFile {
        return {
            format: 0,
            ticksPerBeat: 480,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 500_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            events: events,
            durationTicks: durationTicks,
            portCount: 1
        };
    }
}

describe('MidiSequencer — TempoChange dispatch', () => {
    it('calls setTempo when a TempoChange event is reached', () => {
        const seq = new MidiSequencer();
        const synth = new StubSynth();

        // Tempo change at tick 100 (= sample 100 in 1:1 mapping), 90 BPM = 666_667 µs/beat
        const midi = MidiSequencerTestHelpers.makeUnitTestMidi([], 44100, [
            { ticks: 0, microsecondsPerBeat: 1_000_000 },
            { ticks: 100, microsecondsPerBeat: 666_667 }
        ]);
        seq.load(midi, 44100);
        seq.play();
        seq.advance(synth, 128); // block covers sample 0–127, includes position 100

        expect(synth.tempoUpdates.length).toBe(1);
        expect(synth.tempoUpdates[0].microsecondsPerQuarterNote).toBe(666_667);
    });

    it('does not call setTempo before the event samplePosition', () => {
        const seq = new MidiSequencer();
        const synth = new StubSynth();

        const midi = MidiSequencerTestHelpers.makeUnitTestMidi([], 44100, [
            { ticks: 0, microsecondsPerBeat: 1_000_000 },
            { ticks: 200, microsecondsPerBeat: 666_667 }
        ]);
        seq.load(midi, 44100);
        seq.play();
        seq.advance(synth, 128); // block covers 0–127, event at 200 is NOT yet reached

        expect(synth.tempoUpdates.length).toBe(0);
    });

    it('fires the event in the correct block when it falls mid-sequence', () => {
        const seq = new MidiSequencer();
        const synth = new StubSynth();

        // 60 BPM = 1_000_000 µs/beat at tick 256
        const midi = MidiSequencerTestHelpers.makeUnitTestMidi([], 44100, [
            { ticks: 0, microsecondsPerBeat: 1_000_000 },
            { ticks: 256, microsecondsPerBeat: 1_000_000 }
        ]);
        seq.load(midi, 44100);
        seq.play();
        seq.advance(synth, 128); // block 0–127: no event
        expect(synth.tempoUpdates.length).toBe(0);
        seq.advance(synth, 128); // block 128–255: no event
        expect(synth.tempoUpdates.length).toBe(0);
        seq.advance(synth, 128); // block 256–383: event at 256 fires
        expect(synth.tempoUpdates.length).toBe(1);
        expect(synth.tempoUpdates[0].microsecondsPerQuarterNote).toBe(1_000_000);
    });
});

describe('MidiSequencer — tick tracking', () => {
    it('currentTick advances alongside sample position', () => {
        const seq = new MidiSequencer();
        const synth = new StubSynth();

        // 1:1 mapping: tick = sample
        const midi = MidiSequencerTestHelpers.makeUnitTestMidi([], 44100);
        seq.load(midi, 44100);
        expect(seq.currentTick).toBe(0);
        seq.play();
        seq.advance(synth, 128);
        expect(seq.currentTick).toBeCloseTo(128, 0);
        seq.advance(synth, 128);
        expect(seq.currentTick).toBeCloseTo(256, 0);
    });

    it('seek(tick) updates currentTick and currentSample', () => {
        const seq = new MidiSequencer();

        const midi = MidiSequencerTestHelpers.makeUnitTestMidi([], 44100);
        seq.load(midi, 44100);
        seq.seek(1000);
        expect(seq.currentTick).toBe(1000);
        // With 1:1 mapping, sample should equal tick
        expect(seq.currentSample).toBe(1000);
    });

    it('durationTicks is set from MidiFile', () => {
        const seq = new MidiSequencer();
        const midi = MidiSequencerTestHelpers.makeUnitTestMidi([], 9600);
        seq.load(midi, 44100);
        expect(seq.durationTicks).toBe(9600);
    });
});

/**
 * Integration tests that wire a real Synthesizer (+ sonivox.sf2) through MidiSequencer.
 *
 * These tests close the gap identified in the root-cause analysis: the sequencer's dispatch
 * of NoteOn / NoteOff / ProgramChange / ControlChange events was completely untested against
 * a real synthesizer. They guard against regressions in event ordering, voice lifecycle, and
 * effects routing that cannot be caught by unit tests using stub synthesizers.
 */
describe('MidiSequencer — real Synthesizer integration (sonivox.sf2)', () => {
    const SampleRate = 44100;
    const BlockSize = 128;
    let synth: Synthesizer;

    let loaded = false;

    function ensureLoaded(): void {
        if (loaded) {
            return;
        }
        loaded = true;
        const ab = TestData.loadArrayBuffer('test-data/core/sonivox.sf2');
        synth = new Synthesizer(SampleRate);
        synth.loadSoundBank(ab);
    }

    /** Renders `totalSamples` frames by interleaving seq.advance() + synth.synthesize(). */
    function renderSequence(midi: MidiFile, totalSamples: number): Float32Array {
        synth.resetForSeek();
        const seq = new MidiSequencer();
        seq.load(midi, SampleRate);
        seq.play();

        const output = new Float32Array(totalSamples * 2);
        for (let offset = 0; offset < totalSamples; offset += BlockSize) {
            const count = Math.min(BlockSize, totalSamples - offset);
            seq.advance(synth, count);
            const block = new Float32Array(count * 2);
            synth.synthesize(block);
            output.set(block, offset * 2);
        }
        return output;
    }

    /** Maximum absolute value of a buffer. */
    function maxAbs(buf: Float32Array): number {
        let m = 0;
        for (let i = 0; i < buf.length; i++) {
            const v = Math.abs(buf[i]);
            if (v > m) {
                m = v;
            }
        }
        return m;
    }

    /** Root-mean-square of a buffer. */
    function rms(buf: Float32Array): number {
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
            sum += buf[i] * buf[i];
        }
        return Math.sqrt(sum / buf.length);
    }

    /** Left-channel samples from an interleaved stereo buffer in frame range [start, end). */
    function leftWindow(stereo: Float32Array, startFrame: number, endFrame: number): Float32Array {
        const out = new Float32Array(endFrame - startFrame);
        for (let i = 0; i < out.length; i++) {
            out[i] = stereo[(startFrame + i) * 2];
        }
        return out;
    }

    /** DFT amplitude at a single frequency — O(N) per call. */
    function dftEnergyAt(samples: Float32Array, freqHz: number, sampleRate: number): number {
        const omega = (2 * Math.PI * freqHz) / sampleRate;
        let re = 0;
        let im = 0;
        for (let i = 0; i < samples.length; i++) {
            re += samples[i] * Math.cos(omega * i);
            im -= samples[i] * Math.sin(omega * i);
        }
        return Math.sqrt(re * re + im * im) / samples.length;
    }

    it('Test A: ProgramChange before NoteOn uses the correct program (Steel Gt E3 ≈ 164.8 Hz)', () => {
        ensureLoaded();
        const Total = SampleRate + 4096;
        // At 120 BPM / PPQ 480: tick 0 → sample 0
        const midi = MidiSequencerTestHelpers.makeIntegrationMidi(
            [
                { ticks: 0, type: 'programChange', channel: 0, program: 25 },
                { ticks: 0, type: 'noteOn', channel: 0, key: 52, velocity: 100 }
            ],
            Math.ceil(Total / (((SampleRate / 480) * 500_000) / 1_000_000))
        );
        const output = renderSequence(midi, Total);

        expect(maxAbs(output)).toBeGreaterThan(0.001);

        const mono = leftWindow(output, 4096, Total);
        expect(dftEnergyAt(mono, 164.81, SampleRate) / dftEnergyAt(mono, 167.49, SampleRate)).toBeGreaterThan(2.0);
    });

    it('Test B: NoteOn before ProgramChange at same tick uses the prior program', () => {
        ensureLoaded();
        const Total = SampleRate;

        const correctOrder = renderSequence(
            MidiSequencerTestHelpers.makeIntegrationMidi(
                [
                    { ticks: 0, type: 'programChange', channel: 0, program: 25 },
                    { ticks: 0, type: 'noteOn', channel: 0, key: 52, velocity: 100 }
                ],
                960
            ),
            Total
        );
        const wrongOrder = renderSequence(
            MidiSequencerTestHelpers.makeIntegrationMidi(
                [
                    { ticks: 0, type: 'programChange', channel: 0, program: 0 },
                    { ticks: 0, type: 'noteOn', channel: 0, key: 52, velocity: 100 },
                    { ticks: 0, type: 'programChange', channel: 0, program: 25 }
                ],
                960
            ),
            Total
        );

        expect(maxAbs(correctOrder)).toBeGreaterThan(0.001);
        expect(maxAbs(wrongOrder)).toBeGreaterThan(0.001);

        const rmsCorrect = rms(correctOrder);
        const rmsWrong = rms(wrongOrder);
        const relDiff = Math.abs(rmsCorrect - rmsWrong) / Math.max(rmsCorrect, rmsWrong);
        expect(relDiff).toBeGreaterThan(0.05);
    });

    it('Test C: NoteOff terminates voice — output decays to near-silence after release', () => {
        ensureLoaded();
        const NoteFrames = SampleRate / 2; // 0.5 s note
        const ReleaseFrames = SampleRate * 2; // 2 s for release
        const Total = NoteFrames + ReleaseFrames;
        // At 120 BPM / PPQ 480: 0.5s = 480 ticks (exactly 1 beat)
        const NoteOffTick = 480;

        const midi = MidiSequencerTestHelpers.makeIntegrationMidi(
            [
                { ticks: 0, type: 'programChange', channel: 0, program: 25 },
                { ticks: 0, type: 'noteOn', channel: 0, key: 52, velocity: 100 },
                { ticks: NoteOffTick, type: 'noteOff', channel: 0, key: 52 }
            ],
            NoteOffTick + 960
        );
        const output = renderSequence(midi, Total);

        expect(maxAbs(leftWindow(output, 0, NoteFrames))).toBeGreaterThan(0.001);
        expect(maxAbs(leftWindow(output, Total - 4096, Total))).toBeLessThan(0.01);
    });

    it('Test D: CC91 (reverb send) — higher send level adds reverb energy to the output', () => {
        ensureLoaded();
        synth.setReverbType(3); // Hall 1
        const Total = SampleRate;

        const dryOnly = renderSequence(
            MidiSequencerTestHelpers.makeIntegrationMidi(
                [
                    { ticks: 0, type: 'controlChange', channel: 0, cc: 91, value: 0 },
                    { ticks: 0, type: 'programChange', channel: 0, program: 25 },
                    { ticks: 0, type: 'noteOn', channel: 0, key: 52, velocity: 100 }
                ],
                960
            ),
            Total
        );

        const withReverb = renderSequence(
            MidiSequencerTestHelpers.makeIntegrationMidi(
                [
                    { ticks: 0, type: 'controlChange', channel: 0, cc: 91, value: 127 },
                    { ticks: 0, type: 'programChange', channel: 0, program: 25 },
                    { ticks: 0, type: 'noteOn', channel: 0, key: 52, velocity: 100 }
                ],
                960
            ),
            Total
        );

        const dryRms = rms(leftWindow(dryOnly, 4096, Total));
        const wetRms = rms(leftWindow(withReverb, 4096, Total));

        expect(wetRms).toBeGreaterThan(dryRms);
    });
});

/**
 * Regression — seek-with-replay restores past channel state.
 *
 * Canon Rock.mid sets CC7=72 on ch2 at tick 0. When the user paused and resumed
 * playback in the playground, `resetForSeek()` cleared all channel CCs to GM
 * defaults (CC7=100) and the sequencer continued from the pause position
 * without re-dispatching the tick-0 CC7, so ch2 notes played ~5.8 dB louder
 * than on the first play-through. The fix: `seek(tick, synth)` replays every
 * non-note event in `[0, tick)` onto `synth`.
 */
describe('MidiSequencer.seek — channel state replay after pause/resume', () => {
    it('seek(tick, synth) re-dispatches past CC events', () => {
        const seq = new MidiSequencer();
        const synth = new StubSynth();

        const midi = MidiSequencerTestHelpers.makeUnitTestMidi(
            [
                { ticks: 0, type: 'controlChange', channel: 2, cc: 7, value: 72 },
                { ticks: 100, type: 'noteOn', channel: 2, key: 50, velocity: 95 },
                { ticks: 200, type: 'noteOff', channel: 2, key: 50 }
            ],
            300
        );
        seq.load(midi, 44100);

        // Advance past the CC7=72 and the noteOn (everything before tick 200)
        seq.play();
        seq.advance(synth, 150);
        expect(synth.controlChangeRecords.length).toBe(1);
        SeqRecordAssert.cc(synth.controlChangeRecords[0], 2, 7, 72);

        // Simulate pause → resetForSeek → seek(tick, synth) cycle.
        // The replay should re-dispatch CC7=72 even though the event is now "past"
        // (its samplePosition < currentSample at the seek point).
        synth.controlChangeRecords = [];
        seq.pause();
        seq.seek(150, synth);

        expect(synth.controlChangeRecords.length).toBe(1);
        SeqRecordAssert.cc(synth.controlChangeRecords[0], 2, 7, 72);
    });

    it('seek(tick) without synth does NOT replay events (backwards compat)', () => {
        const seq = new MidiSequencer();
        const synth = new StubSynth();

        const midi = MidiSequencerTestHelpers.makeUnitTestMidi(
            [{ ticks: 0, type: 'controlChange', channel: 2, cc: 7, value: 72 }],
            300
        );
        seq.load(midi, 44100);
        seq.play();
        seq.advance(synth, 150);

        synth.controlChangeRecords = [];
        seq.seek(150);

        expect(synth.controlChangeRecords.length).toBe(0);
    });

    it('replay covers all state-change event types but skips notes and metronome', () => {
        const seq = new MidiSequencer();
        const synth = new StubSynth();

        const midi = MidiSequencerTestHelpers.makeUnitTestMidi(
            [
                { ticks: 0, type: 'controlChange', channel: 0, cc: 7, value: 72 },
                { ticks: 10, type: 'programChange', channel: 0, program: 49 },
                { ticks: 20, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
                { ticks: 30, type: 'pitchBend', channel: 0, value: 9000 },
                { ticks: 40, type: 'controlChange', channel: 1, cc: 10, value: 96 },
                { ticks: 50, type: 'noteOff', channel: 0, key: 60 }
            ],
            300
        );
        seq.load(midi, 44100);
        seq.play();
        seq.advance(synth, 200); // cover all 6 events

        synth.controlChangeRecords = [];
        synth.programChangeRecords = [];
        seq.seek(200, synth);

        // Both CCs and the program change should be replayed; noteOn/noteOff should not.
        expect(synth.controlChangeRecords.length).toBe(2);
        SeqRecordAssert.cc(synth.controlChangeRecords[0], 0, 7, 72);
        SeqRecordAssert.cc(synth.controlChangeRecords[1], 1, 10, 96);
        expect(synth.programChangeRecords.length).toBe(1);
        SeqRecordAssert.program(synth.programChangeRecords[0], 0, 49);
    });

    it('dispatches noteBend with the 32-bit MIDI 2.0 value scaled to 14-bit wheel units and does not replay it on seek', () => {
        const seq = new MidiSequencer();
        const synth = new StubSynth();
        const midi = MidiSequencerTestHelpers.makeUnitTestMidi(
            [
                { ticks: 10, type: 'noteBend', channel: 3, key: 64, value: 2147483648 },
                { ticks: 20, type: 'noteBend', channel: 3, key: 64, value: 3221225472 },
                { ticks: 30, type: 'noteBend', channel: 3, key: 64, value: 4294967295 }
            ],
            300
        );
        seq.load(midi, 44100);
        seq.play();
        seq.advance(synth, 200);

        expect(synth.noteBendRecords.length).toBe(3);
        SeqRecordAssert.noteBend(synth.noteBendRecords[0], 3, 64, 8192);
        SeqRecordAssert.noteBend(synth.noteBendRecords[1], 3, 64, 12288);
        expect(synth.noteBendRecords[2].value).toBeCloseTo(16384, 2);

        synth.noteBendRecords = [];
        seq.seek(200, synth);
        expect(synth.noteBendRecords.length).toBe(0);
    });

    it('seek(0, synth) is a no-op replay (no past events)', () => {
        const seq = new MidiSequencer();
        const synth = new StubSynth();

        const midi = MidiSequencerTestHelpers.makeUnitTestMidi(
            [{ ticks: 50, type: 'controlChange', channel: 0, cc: 7, value: 72 }],
            100
        );
        seq.load(midi, 44100);
        seq.seek(0, synth);

        expect(synth.controlChangeRecords.length).toBe(0);
    });
});
