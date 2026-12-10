import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiEvent, MidiFile, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { TickSampleConverter } from '@coderline/alphasynth/player/TickSampleConverter';

/**
 * The count-in leading into a song tick: a song of metronome clicks only, one bar at the tempo
 * and meter of that tick.
 *
 * @record
 * @internal
 */
export interface CountInPlan {
    /** Tempo of the count-in in microseconds per beat (sanitised). */
    microsecondsPerBeat: number;
    /** Beats per bar of the count-in's meter. */
    numerator: number;
    /** Denominator of the count-in's meter as a power of two. */
    denominatorPow: number;
    /** Ticks per beat, those of the song. */
    ticksPerBeat: number;
    /** Length of the count-in in ticks. */
    durationTicks: number;
}

/**
 * Plans the count-in of a play: one bar at the tempo and meter of the start tick, extended to the
 * beat the start tick falls on, so the song continues on the count-in's click grid (alphaTab
 * `MidiFileSequencer.generateCountInMidi`). The renderer ({@link SynthWorkerHandler}) plays it,
 * and the {@link PlaybackTimeline} reports its clicks; both plan through this class, so their
 * count-ins are identical.
 *
 * @internal
 */
export class CountInPlanner {
    /**
     * The count-in leading into `songTick` of the song given by its events, maps, ticks per beat
     * and length.
     */
    public static plan(
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number,
        songTick: number
    ): CountInPlan {
        const tempoUs = CountInPlanner._tempoAt(tempoMap, songTick);
        let numerator = 4;
        let denomPow = 2;
        for (let i = 0; i < timeSigMap.length && timeSigMap[i].ticks <= songTick; i++) {
            numerator = timeSigMap[i].numerator;
            denomPow = timeSigMap[i].denominatorPow;
        }
        let intervalTicks = ticksPerBeat * (4 / (1 << denomPow));
        let clicks = numerator;
        let shortenTicks = 0;
        // One tick of tolerance for the rounding of seek positions.
        const next = MidiSequencer.findMetronomeClick(events, timeSigMap, ticksPerBeat, durationTicks, songTick - 1);
        if (next !== null) {
            const distance = next.tick > songTick ? next.tick - songTick : 0;
            if (distance < next.intervalTicks) {
                numerator = next.beatsPerBar;
                denomPow = next.denominatorPow;
                intervalTicks = next.intervalTicks;
                clicks = numerator + next.beatInBar;
                shortenTicks = distance;
            }
        }
        return {
            microsecondsPerBeat: tempoUs,
            numerator: numerator,
            denominatorPow: denomPow,
            ticksPerBeat: ticksPerBeat,
            durationTicks: clicks * intervalTicks - shortenTicks
        };
    }

    /** The count-in as a song for a {@link MidiSequencer}: no events but its generated clicks. */
    public static toMidiFile(plan: CountInPlan): MidiFile {
        return {
            format: 0,
            ticksPerBeat: plan.ticksPerBeat,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: plan.microsecondsPerBeat }],
            timeSigMap: [{ ticks: 0, numerator: plan.numerator, denominatorPow: plan.denominatorPow }],
            events: [],
            durationTicks: plan.durationTicks,
            portCount: 1
        };
    }

    /** Tempo (µs per beat, sanitised) in effect at `tick`. */
    private static _tempoAt(tempoMap: Array<MidiTempoEvent>, tick: number): number {
        let us = tempoMap.length > 0 ? tempoMap[0].microsecondsPerBeat : 500000;
        for (let i = 1; i < tempoMap.length && tempoMap[i].ticks <= tick; i++) {
            us = tempoMap[i].microsecondsPerBeat;
        }
        return TickSampleConverter.sanitizeMicrosecondsPerBeat(us);
    }
}
