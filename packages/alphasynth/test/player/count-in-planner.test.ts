import { type CountInPlan, CountInPlanner } from '@coderline/alphasynth/player/CountInPlanner';
import type { MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { TickSampleConverter } from '@coderline/alphasynth/player/TickSampleConverter';
import { describe, expect, it } from 'vitest';

/**
 * Count-in plans for songs without events (the metronome grid of the time signatures), 960 ticks
 * per quarter note. The expected bar lengths are counted in beats of the meter by hand.
 *
 * @internal
 */
class CountInPlannerTestHelpers {
    static readonly tpb: number = 960;

    static plan(tempoMap: Array<MidiTempoEvent>, timeSigMap: Array<MidiTimeSigEvent>, startTick: number): CountInPlan {
        return CountInPlanner.plan([], tempoMap, timeSigMap, CountInPlannerTestHelpers.tpb, 960 * 64, startTick);
    }

    static tempo(bpm: number): Array<MidiTempoEvent> {
        return [{ ticks: 0, microsecondsPerBeat: Math.round(60_000_000 / bpm) }];
    }

    static meter(numerator: number, denominatorPow: number): Array<MidiTimeSigEvent> {
        return [{ ticks: 0, numerator: numerator, denominatorPow: denominatorPow }];
    }

    /** The count-in's length in milliseconds through the converter of its own song. */
    static lengthMs(plan: CountInPlan): number {
        const midi = CountInPlanner.toMidiFile(plan);
        const converter = new TickSampleConverter(midi.tempoMap, midi.ticksPerBeat, 48000);
        return (converter.ticksToSamples(plan.durationTicks) / 48000) * 1000;
    }
}

describe('Count-in plans', () => {
    it('plans one 4/4 bar at 120 and at 60 BPM from the song start', () => {
        const fast = CountInPlannerTestHelpers.plan(
            CountInPlannerTestHelpers.tempo(120),
            CountInPlannerTestHelpers.meter(4, 2),
            0
        );
        expect(fast.durationTicks).toBe(3840);
        expect(fast.microsecondsPerBeat).toBe(500000);
        expect(fast.numerator).toBe(4);
        expect(fast.denominatorPow).toBe(2);
        expect(CountInPlannerTestHelpers.lengthMs(fast)).toBeCloseTo(2000, 3);

        const slow = CountInPlannerTestHelpers.plan(
            CountInPlannerTestHelpers.tempo(60),
            CountInPlannerTestHelpers.meter(4, 2),
            0
        );
        expect(slow.durationTicks).toBe(3840);
        expect(CountInPlannerTestHelpers.lengthMs(slow)).toBeCloseTo(4000, 3);
    });

    it('plans one 3/4 bar at 90 and at 180 BPM', () => {
        const a = CountInPlannerTestHelpers.plan(
            CountInPlannerTestHelpers.tempo(90),
            CountInPlannerTestHelpers.meter(3, 2),
            0
        );
        expect(a.durationTicks).toBe(2880);
        expect(a.numerator).toBe(3);
        expect(CountInPlannerTestHelpers.lengthMs(a)).toBeCloseTo(2000, 1);

        const b = CountInPlannerTestHelpers.plan(
            CountInPlannerTestHelpers.tempo(180),
            CountInPlannerTestHelpers.meter(3, 2),
            0
        );
        expect(b.durationTicks).toBe(2880);
        expect(CountInPlannerTestHelpers.lengthMs(b)).toBeCloseTo(1000, 1);
    });

    it('plans one 6/8 bar of six eighths at 120 and at 60 BPM', () => {
        const a = CountInPlannerTestHelpers.plan(
            CountInPlannerTestHelpers.tempo(120),
            CountInPlannerTestHelpers.meter(6, 3),
            0
        );
        expect(a.durationTicks).toBe(2880);
        expect(a.numerator).toBe(6);
        expect(a.denominatorPow).toBe(3);
        expect(CountInPlannerTestHelpers.lengthMs(a)).toBeCloseTo(1500, 3);

        const b = CountInPlannerTestHelpers.plan(
            CountInPlannerTestHelpers.tempo(60),
            CountInPlannerTestHelpers.meter(6, 3),
            0
        );
        expect(b.durationTicks).toBe(2880);
        expect(CountInPlannerTestHelpers.lengthMs(b)).toBeCloseTo(3000, 3);
    });

    it('extends the bar to the beat a start in the middle of a bar falls on', () => {
        // bar 2, beat 3 of 4/4: one bar plus two beats
        const onBeat = CountInPlannerTestHelpers.plan(
            CountInPlannerTestHelpers.tempo(120),
            CountInPlannerTestHelpers.meter(4, 2),
            5760
        );
        expect(onBeat.durationTicks).toBe(5760);
        expect(CountInPlannerTestHelpers.lengthMs(onBeat)).toBeCloseTo(3000, 3);

        // half a beat later: up to the next beat, minus the half beat before it
        const betweenBeats = CountInPlannerTestHelpers.plan(
            CountInPlannerTestHelpers.tempo(120),
            CountInPlannerTestHelpers.meter(4, 2),
            6240
        );
        expect(betweenBeats.durationTicks).toBe(6240);
        expect(CountInPlannerTestHelpers.lengthMs(betweenBeats)).toBeCloseTo(3250, 3);

        // bar 2, eighth 4 of 6/8: one bar plus three eighths
        const compound = CountInPlannerTestHelpers.plan(
            CountInPlannerTestHelpers.tempo(120),
            CountInPlannerTestHelpers.meter(6, 3),
            4320
        );
        expect(compound.durationTicks).toBe(4320);
    });

    it('takes tempo and meter in effect at the start tick', () => {
        const tempoMap: Array<MidiTempoEvent> = [
            { ticks: 0, microsecondsPerBeat: 500000 },
            { ticks: 3840, microsecondsPerBeat: 1000000 }
        ];
        const timeSigMap: Array<MidiTimeSigEvent> = [
            { ticks: 0, numerator: 4, denominatorPow: 2 },
            { ticks: 3840, numerator: 3, denominatorPow: 2 }
        ];
        const plan = CountInPlannerTestHelpers.plan(tempoMap, timeSigMap, 3840);
        expect(plan.microsecondsPerBeat).toBe(1000000);
        expect(plan.numerator).toBe(3);
        expect(plan.durationTicks).toBe(2880);
        expect(CountInPlannerTestHelpers.lengthMs(plan)).toBeCloseTo(3000, 3);
    });

    it('describes the count-in as a song of generated clicks only', () => {
        const plan = CountInPlannerTestHelpers.plan(
            CountInPlannerTestHelpers.tempo(120),
            CountInPlannerTestHelpers.meter(3, 2),
            0
        );
        const midi = CountInPlanner.toMidiFile(plan);
        expect(midi.events.length).toBe(0);
        expect(midi.ticksPerBeat).toBe(960);
        expect(midi.durationTicks).toBe(2880);
        expect(midi.tempoMap[0].microsecondsPerBeat).toBe(500000);
        expect(midi.timeSigMap[0].numerator).toBe(3);
        expect(midi.timeSigMap[0].denominatorPow).toBe(2);
    });
});
