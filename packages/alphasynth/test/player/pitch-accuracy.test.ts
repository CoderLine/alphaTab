import { SynthHelper } from '@coderline/alphasynth/core/core/SynthHelper';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { MidiParser } from '@coderline/alphasynth/player/MidiParser';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import { TickSampleConverter } from '@coderline/alphasynth/player/TickSampleConverter';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * Static helpers for the pitch-accuracy tests. Top-level functions/consts are
 * not transpilable to C#/Kotlin; statics on a class lower cleanly.
 *
 * @internal
 */
class PitchAccuracyTestHelpers {
    /**
     * DFT amplitude at a single frequency — O(N) per call.
     *
     * Returns the normalised magnitude of the signal at `freqHz`. Use the ratio
     * of two calls at the correct vs buggy frequency to assert pitch accuracy
     * without sensitivity to overall amplitude.
     */
    static dftEnergyAt(samples: Float32Array, freqHz: number, sampleRate: number): number {
        const omega = (2 * Math.PI * freqHz) / sampleRate;
        let re = 0;
        let im = 0;
        for (let i = 0; i < samples.length; i++) {
            re += samples[i] * Math.cos(omega * i);
            im -= samples[i] * Math.sin(omega * i);
        }
        return Math.sqrt(re * re + im * im) / samples.length;
    }
}

// ── Section 1: Math primitives ────────────────────────────────────────────────
//
// Verifies SynthHelper.centsToMultiplier before touching audio synthesis.
// If any of these fail the bug is in MathTables — fix there first.

describe('SynthHelper.centsToMultiplier — math primitives', () => {
    it('0 cents = 1.0 (unison)', () => expect(SynthHelper.centsToMultiplier(0)).toBeCloseTo(1.0, 9));
    it('1200 cents = 2.0 (one octave up)', () => expect(SynthHelper.centsToMultiplier(1200)).toBeCloseTo(2.0, 6));
    it('-1200 cents = 0.5 (one octave down)', () => expect(SynthHelper.centsToMultiplier(-1200)).toBeCloseTo(0.5, 6));
    it('100 cents = 2^(1/12) (one semitone)', () =>
        expect(SynthHelper.centsToMultiplier(100)).toBeCloseTo(Math.pow(2, 1 / 12), 6));
    it('700 cents = 2^(7/12) (perfect fifth)', () =>
        expect(SynthHelper.centsToMultiplier(700)).toBeCloseTo(Math.pow(2, 7 / 12), 5));
    it('2400 cents = 4.0 (two octaves up)', () => expect(SynthHelper.centsToMultiplier(2400)).toBeCloseTo(4.0, 6));
});

// ── Section 2: Direct synthesis pitch accuracy ────────────────────────────────
//
// Control group: calls synth.noteOn() directly (no MidiParser in the path).
// If Section 1 passes but these fail the bug is in Voice/Oscillator.

describe('pitch accuracy — direct synthesis (sonivox.sf2)', () => {
    const SampleRate = 44100;
    const Skip = 4096;
    const Total = SampleRate + Skip;
    const Block = 128;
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

    /** Renders TOTAL frames, returns interleaved stereo Float32Array. */
    function renderNote(channel: number, key: number, velocity: number, program: number): Float32Array {
        synth.resetForSeek();
        synth.programChange(channel, program);
        synth.noteOn(channel, key, velocity);
        const output = new Float32Array(Total * 2);
        for (let offset = 0; offset < Total; offset += Block) {
            const count = Math.min(Block, Total - offset);
            const block = new Float32Array(count * 2);
            synth.synthesize(block);
            output.set(block, offset * 2);
        }
        return output;
    }

    /** Extracts the left channel after skipping the first skipFrames frames. */
    function monoWindow(stereo: Float32Array, skipFrames: number): Float32Array {
        const length = stereo.length / 2 - skipFrames;
        const out = new Float32Array(length);
        for (let i = 0; i < length; i++) {
            out[i] = stereo[(skipFrames + i) * 2];
        }
        return out;
    }

    it('A4 (prog 0 Piano, note 69): energy at 440 Hz > 4× energy at 466 Hz (one semitone up)', () => {
        ensureLoaded();
        // Catches any semitone-level error: wrong scaleTuning, broken centsToMultiplier,
        // or fundamentally wrong basePitchCents formula.
        const mono = monoWindow(renderNote(0, 69, 100, 0), Skip);
        const energyCorrect = PitchAccuracyTestHelpers.dftEnergyAt(mono, 440.0, SampleRate);
        const energySemitoneUp = PitchAccuracyTestHelpers.dftEnergyAt(mono, 466.16, SampleRate);
        expect(energyCorrect / energySemitoneUp).toBeGreaterThan(4.0);
    });

    it('Steel Guitar E3 (prog 25, note 52): energy at 164.81 Hz > 2× energy at 167.49 Hz', () => {
        ensureLoaded();
        // Catches pitchCorrection double-application regression (pitchCorrection=+28 for this
        // zone → buggy output was 167.49 Hz instead of the correct 164.81 Hz).
        const mono = monoWindow(renderNote(0, 52, 100, 25), Skip);
        const energyCorrect = PitchAccuracyTestHelpers.dftEnergyAt(mono, 164.81, SampleRate);
        const energyBuggy = PitchAccuracyTestHelpers.dftEnergyAt(mono, 167.49, SampleRate);
        expect(energyCorrect / energyBuggy).toBeGreaterThan(2.0);
    });

    it('Steel Guitar C3 (prog 25, note 48): energy at 130.81 Hz > 2× energy at 132.93 Hz', () => {
        ensureLoaded();
        // Same pitchCorrection regression check for the transposed note.
        const mono = monoWindow(renderNote(0, 48, 100, 25), Skip);
        const energyCorrect = PitchAccuracyTestHelpers.dftEnergyAt(mono, 130.81, SampleRate);
        const energyBuggy = PitchAccuracyTestHelpers.dftEnergyAt(mono, 132.93, SampleRate);
        expect(energyCorrect / energyBuggy).toBeGreaterThan(2.0);
    });
});

// ── Section 3: Full pipeline — C3.mid through MidiParser ─────────────────────
//
// Exercises the exact path used by the playground: file bytes → MidiParser →
// MidiSequencer → Synthesizer. If Section 2 passes but this fails, the bug is
// in MidiParser (tick→sample conversion, tempo handling, or event ordering).

describe('C3.mid full pipeline (MidiParser → MidiSequencer → Synthesizer)', () => {
    const SampleRate = 44100;
    const Block = 128;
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

    it('Steel Guitar notes (prog 25, note 48) play at C3 = 130.81 Hz', () => {
        ensureLoaded();
        const ab = TestData.loadArrayBuffer('test-data/core/C3.mid');
        const midiFile = MidiParser.parse(ab);

        synth.resetForSeek();
        const seq = new MidiSequencer();
        seq.load(midiFile, SampleRate);
        seq.play();

        const durationSamples = seq.durationSamples;
        const output = new Float32Array(durationSamples * 2);
        for (let offset = 0; offset < durationSamples; offset += Block) {
            const count = Math.min(Block, durationSamples - offset);
            seq.advance(synth, count);
            const block = new Float32Array(count * 2);
            synth.synthesize(block);
            output.set(block, offset * 2);
        }

        // C3.mid: tick=0 NoteOn fires before ProgramChange (MIDI authoring issue) → Piano.
        // tick=480 NoteOff + NoteOn → this is the first Steel Guitar note.
        // Filter for the second NoteOn on ch=0 note=48 to get the Steel Guitar note's
        // tick position, then convert to sample for the analysis window.
        const converter = new TickSampleConverter(midiFile.tempoMap, midiFile.ticksPerBeat, SampleRate);
        const steelGtNoteOns = midiFile.events.filter(
            e => e.type === 'noteOn' && e.channel === 0 && e.key === 48 && e.velocity > 0
        );
        // [0] = Piano note at tick=0, [1] = first Steel Guitar note at tick=480.
        const noteStart = converter.ticksToSamples(steelGtNoteOns[1].ticks);
        const skip = 1024; // skip attack transient
        const windowSize = 20000; // ~0.45 s: fits within the 0.5 s note duration

        const mono = new Float32Array(windowSize);
        for (let i = 0; i < windowSize; i++) {
            mono[i] = output[(noteStart + skip + i) * 2];
        }

        // Compare energy at C3 (correct) vs C#3 (one semitone up = 138.59 Hz).
        // At 20000 samples resolution = 2.21 Hz; C3/C#3 separation = 7.78 Hz = 3.5 bins.
        // Threshold of 2.0 is conservative — real ratio for a correctly pitched note ≫ 10.
        const energyC3 = PitchAccuracyTestHelpers.dftEnergyAt(mono, 130.81, SampleRate);
        const energyCsharp3 = PitchAccuracyTestHelpers.dftEnergyAt(mono, 138.59, SampleRate);
        expect(energyC3 / energyCsharp3).toBeGreaterThan(2.0);
    });
});
