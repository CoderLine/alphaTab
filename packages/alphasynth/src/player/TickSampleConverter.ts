import type { MidiTempoEvent } from '@coderline/alphasynth/player/MidiTypes';

/**
 * Pre-built lookup entry for tempo map segments.
 * @record
 *
 * @internal
 */
interface TempoSegment {
    /** Absolute tick position where this segment begins. */
    startTick: number;
    /** Absolute sample position where this segment begins. */
    startSample: number;
    /** Tempo in microseconds per beat for this segment. */
    tempoUs: number;
}

/**
 * Converts between MIDI tick positions and audio sample positions using a
 * pre-built tempo map. Constructed once after MIDI parsing; both directions
 * use binary search for O(log N) lookup.
 *
 * This class is fully transpilable to C#/Kotlin — it uses only typed arrays
 * and simple math.
 *
 * @internal
 */
export class TickSampleConverter {
    /** 1 BPM: the slowest tempo accepted (alphaTab `MidiFileSequencer._sanitizeBpm`). */
    static readonly MaxMicrosecondsPerBeat: number = 60_000_000;

    /**
     * Clamps a tempo to at least 1 BPM. Zero, negative and non-finite values
     * (malformed set-tempo events) also map to 1 BPM, so every tick has a
     * finite, non-zero duration.
     */
    static sanitizeMicrosecondsPerBeat(microsecondsPerBeat: number): number {
        if (!(microsecondsPerBeat > 0) || microsecondsPerBeat > TickSampleConverter.MaxMicrosecondsPerBeat) {
            return TickSampleConverter.MaxMicrosecondsPerBeat;
        }
        return microsecondsPerBeat;
    }

    /** Returns `tempoMap` when every tempo is valid, otherwise a copy with sanitised tempos. */
    static sanitizeTempoMap(tempoMap: Array<MidiTempoEvent>): Array<MidiTempoEvent> {
        let valid = true;
        for (let i = 0; i < tempoMap.length; i++) {
            const us = tempoMap[i].microsecondsPerBeat;
            if (TickSampleConverter.sanitizeMicrosecondsPerBeat(us) !== us) {
                valid = false;
                break;
            }
        }
        if (valid) {
            return tempoMap;
        }
        const out: Array<MidiTempoEvent> = [];
        for (let i = 0; i < tempoMap.length; i++) {
            out.push({
                ticks: tempoMap[i].ticks,
                microsecondsPerBeat: TickSampleConverter.sanitizeMicrosecondsPerBeat(tempoMap[i].microsecondsPerBeat)
            });
        }
        return out;
    }

    private readonly _segments: Array<TempoSegment>;
    private readonly _ticksPerBeat: number;
    private readonly _sampleRate: number;

    /**
     * @param tempoMap     Tempo events from the parsed MIDI file (sorted by tick).
     * @param ticksPerBeat MIDI file PPQ (ticks per quarter note).
     * @param sampleRate   Host audio sample rate in Hz.
     */
    constructor(rawTempoMap: Array<MidiTempoEvent>, ticksPerBeat: number, sampleRate: number) {
        const tempoMap = TickSampleConverter.sanitizeTempoMap(rawTempoMap);
        this._ticksPerBeat = ticksPerBeat;
        this._sampleRate = sampleRate;

        // Build segment list from the tempo map.
        this._segments = new Array<TempoSegment>(tempoMap.length);
        let currentTempo = tempoMap[0].microsecondsPerBeat;
        let segStartTick = 0;
        let segStartSample = 0;
        this._segments[0] = { startTick: 0, startSample: 0, tempoUs: currentTempo };

        for (let i = 1; i < tempoMap.length; i++) {
            const entry = tempoMap[i];
            const deltaTicks = entry.ticks - segStartTick;
            const deltaSec = (deltaTicks / ticksPerBeat) * (currentTempo / 1_000_000);
            segStartSample += deltaSec * sampleRate;
            segStartTick = entry.ticks;
            currentTempo = entry.microsecondsPerBeat;
            this._segments[i] = { startTick: segStartTick, startSample: segStartSample, tempoUs: currentTempo };
        }
    }

    /** Converts an absolute tick position to an absolute sample position. */
    ticksToSamples(ticks: number): number {
        const seg = this._findSegmentForTick(ticks);
        const deltaTicks = ticks - seg.startTick;
        const deltaSec = (deltaTicks / this._ticksPerBeat) * (seg.tempoUs / 1_000_000);
        return Math.round(seg.startSample + deltaSec * this._sampleRate);
    }

    /** Converts an absolute sample position to the nearest absolute tick position. */
    samplesToTicks(samples: number): number {
        const seg = this._findSegmentForSample(samples);
        const deltaSamples = samples - seg.startSample;
        const deltaSec = deltaSamples / this._sampleRate;
        const deltaTicks = (deltaSec / (seg.tempoUs / 1_000_000)) * this._ticksPerBeat;
        return Math.round(seg.startTick + deltaTicks);
    }

    /** Tempo in BPM of the tempo-map segment containing `ticks`. */
    tempoBpmAtTick(ticks: number): number {
        return 60_000_000 / this._findSegmentForTick(ticks).tempoUs;
    }

    /** Binary search for the last segment whose startTick <= ticks. */
    private _findSegmentForTick(ticks: number): TempoSegment {
        let lo = 0;
        let hi = this._segments.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >>> 1;
            if (this._segments[mid].startTick <= ticks) {
                lo = mid;
            } else {
                hi = mid - 1;
            }
        }
        return this._segments[lo];
    }

    /** Binary search for the last segment whose startSample <= samples. */
    private _findSegmentForSample(samples: number): TempoSegment {
        let lo = 0;
        let hi = this._segments.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >>> 1;
            if (this._segments[mid].startSample <= samples) {
                lo = mid;
            } else {
                hi = mid - 1;
            }
        }
        return this._segments[lo];
    }
}
