import type { BackingTrackSyncPoint as SynthSyncPoint } from '@coderline/alphasynth/player/BackingTrackSyncPoint';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type {
    MidiTempoEvent,
    MidiTimeSigEvent,
    MidiEvent as SynthMidiEvent
} from '@coderline/alphasynth/player/MidiTypes';
import {
    AlphaTabMetronomeEvent,
    type MidiEvent as AlphaTabMidiEvent,
    AlphaTabRestEvent,
    ControlChangeEvent,
    MidiEventType,
    NoteBendEvent,
    NoteOffEvent,
    NoteOnEvent,
    PitchBendEvent,
    ProgramChangeEvent,
    TempoChangeEvent,
    TimeSignatureEvent
} from '@coderline/alphatab/midi/MidiEvent';
import type { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import type { BackingTrackSyncPoint } from '@coderline/alphatab/synth/IAlphaSynth';

/**
 * An alphaTab {@link MidiFile} in the alphasynth event model, plus what is
 * needed to map played events back to alphaTab event classes.
 * @internal
 */
export class SynthMidiConverter {
    /**
     * The `userEvent` id carrying an {@link AlphaTabRestEvent}; the event value is the track index.
     */
    public static readonly RestUserEventId: number = MidiEventType.AlphaTabRest;

    public events: SynthMidiEvent[] = [];
    public tempoMap: MidiTempoEvent[] = [];
    public timeSigMap: MidiTimeSigEvent[] = [];
    public ticksPerBeat: number = 960;
    public durationTicks: number = 0;
    public portCount: number = 1;
    /**
     * The track of the first event seen per channel; alphasynth events carry no track.
     */
    public readonly channelTracks: Map<number, number> = new Map<number, number>();

    /**
     * Converts alphaTab's in-memory MIDI events directly: alphaTab's binary export
     * writes `channel & 0x0f` and would lose the channels of ports beyond the first.
     * Metronome clicks become `metronomeClick`, rests a `userEvent` with
     * {@link RestUserEventId}; end-of-track only extends the duration and raw
     * SysEx events have no alphasynth carrier.
     */
    public static fromMidiFile(midi: MidiFile): SynthMidiConverter {
        const result = new SynthMidiConverter();
        result.ticksPerBeat = midi.division;
        let maxChannel = 0;
        let duration = 0;

        for (const e of midi.events) {
            const ticks = Math.max(0, e.tick);
            if (ticks > duration) {
                duration = ticks;
            }
            const mapped = SynthMidiConverter._convertEvent(e, ticks, result);
            if (!mapped) {
                continue;
            }
            result.events.push(mapped);
            if (
                mapped.type !== 'metronomeClick' &&
                mapped.type !== 'tempoChange' &&
                mapped.type !== 'timeSignatureChange'
            ) {
                if (mapped.channel > maxChannel) {
                    maxChannel = mapped.channel;
                }
                if (!result.channelTracks.has(mapped.channel)) {
                    result.channelTracks.set(mapped.channel, e.track);
                }
            }
        }

        if (result.tempoMap.length === 0 || result.tempoMap[0].ticks !== 0) {
            result.tempoMap.unshift({ ticks: 0, microsecondsPerBeat: 500000 });
        }
        if (result.timeSigMap.length === 0) {
            result.timeSigMap.push({ ticks: 0, numerator: 4, denominatorPow: 2 });
        }
        result.durationTicks = duration;
        result.portCount = Math.floor(maxChannel / 16) + 1;
        return result;
    }

    /**
     * Maps alphaTab sync points to alphasynth records.
     */
    public static convertSyncPoints(syncPoints: BackingTrackSyncPoint[]): SynthSyncPoint[] {
        const result: SynthSyncPoint[] = [];
        for (const p of syncPoints) {
            const mapped: SynthSyncPoint = {
                synthTick: p.synthTick,
                synthTime: p.synthTime,
                synthBpm: p.synthBpm,
                syncTime: p.syncTime,
                syncBpm: p.syncBpm,
                masterBarIndex: p.masterBarIndex,
                masterBarOccurence: p.masterBarOccurence
            };
            result.push(mapped);
        }
        return result;
    }

    /**
     * Maps a `midiEventsPlayed` batch of alphasynth (ascending) to alphaTab event
     * objects in alphaTab's order (each batch reversed). Events without an alphaTab
     * class are dropped.
     */
    public toAlphaTabEvents(events: SynthMidiEvent[]): AlphaTabMidiEvent[] {
        const result: AlphaTabMidiEvent[] = [];
        for (let i = events.length - 1; i >= 0; i--) {
            const mapped = this._toAlphaTabEvent(events[i]);
            if (mapped) {
                result.push(mapped);
            }
        }
        return result;
    }

    private _trackOf(channel: number): number {
        return this.channelTracks.get(channel) ?? 0;
    }

    private _tempoAt(ticks: number): number {
        let microsecondsPerBeat = 500000;
        for (const t of this.tempoMap) {
            if (t.ticks > ticks) {
                break;
            }
            microsecondsPerBeat = t.microsecondsPerBeat;
        }
        return microsecondsPerBeat;
    }

    private _toAlphaTabEvent(e: SynthMidiEvent): AlphaTabMidiEvent | null {
        switch (e.type) {
            case 'noteOn':
                return new NoteOnEvent(this._trackOf(e.channel), e.ticks, e.channel, e.key, e.velocity);
            case 'noteOff':
                return new NoteOffEvent(this._trackOf(e.channel), e.ticks, e.channel, e.key, 0);
            case 'controlChange':
                return new ControlChangeEvent(this._trackOf(e.channel), e.ticks, e.channel, e.cc, e.value);
            case 'programChange':
                return new ProgramChangeEvent(this._trackOf(e.channel), e.ticks, e.channel, e.program);
            case 'pitchBend':
                return new PitchBendEvent(this._trackOf(e.channel), e.ticks, e.channel, e.value);
            case 'noteBend':
                return new NoteBendEvent(this._trackOf(e.channel), e.ticks, e.channel, e.key, e.value);
            case 'tempoChange':
                return new TempoChangeEvent(e.ticks, e.microsecondsPerBeat);
            case 'timeSignatureChange':
                return new TimeSignatureEvent(0, e.ticks, e.numerator, e.denominatorPow, 48, 8);
            case 'metronomeClick': {
                const millis = (e.durationTicks * this._tempoAt(e.ticks)) / (this.ticksPerBeat * 1000);
                return new AlphaTabMetronomeEvent(0, e.ticks, e.beatInBar, e.durationTicks, millis);
            }
            case 'userEvent':
                if (e.id === SynthMidiConverter.RestUserEventId) {
                    return new AlphaTabRestEvent(e.value, e.ticks, e.channel);
                }
                return null;
            default:
                return null;
        }
    }

    private static _convertEvent(e: AlphaTabMidiEvent, ticks: number, into: SynthMidiConverter): SynthMidiEvent | null {
        if (e instanceof NoteOnEvent) {
            const mapped: SynthMidiEvent = {
                ticks,
                type: 'noteOn',
                channel: e.channel,
                key: e.noteKey,
                velocity: e.noteVelocity
            };
            return mapped;
        }
        if (e instanceof NoteOffEvent) {
            const mapped: SynthMidiEvent = { ticks, type: 'noteOff', channel: e.channel, key: e.noteKey };
            return mapped;
        }
        if (e instanceof ControlChangeEvent) {
            const mapped: SynthMidiEvent = {
                ticks,
                type: 'controlChange',
                channel: e.channel,
                cc: e.controller as number,
                value: e.value
            };
            return mapped;
        }
        if (e instanceof ProgramChangeEvent) {
            const mapped: SynthMidiEvent = { ticks, type: 'programChange', channel: e.channel, program: e.program };
            return mapped;
        }
        if (e instanceof PitchBendEvent) {
            const mapped: SynthMidiEvent = { ticks, type: 'pitchBend', channel: e.channel, value: e.value };
            return mapped;
        }
        if (e instanceof NoteBendEvent) {
            const mapped: SynthMidiEvent = {
                ticks,
                type: 'noteBend',
                channel: e.channel,
                key: e.noteKey,
                value: e.value
            };
            return mapped;
        }
        if (e instanceof TempoChangeEvent) {
            const microsecondsPerBeat = Math.round(e.microSecondsPerQuarterNote);
            into.tempoMap.push({ ticks, microsecondsPerBeat });
            const mapped: SynthMidiEvent = { ticks, type: 'tempoChange', channel: 0, microsecondsPerBeat };
            return mapped;
        }
        if (e instanceof TimeSignatureEvent) {
            into.timeSigMap.push({ ticks, numerator: e.numerator, denominatorPow: e.denominatorIndex });
            const mapped: SynthMidiEvent = {
                ticks,
                type: 'timeSignatureChange',
                channel: 0,
                numerator: e.numerator,
                denominatorPow: e.denominatorIndex
            };
            return mapped;
        }
        if (e instanceof AlphaTabMetronomeEvent) {
            return MidiSequencer.metronomeClick(ticks, e.metronomeNumerator, e.metronomeDurationInTicks);
        }
        if (e instanceof AlphaTabRestEvent) {
            const mapped: SynthMidiEvent = {
                ticks,
                type: 'userEvent',
                channel: e.channel,
                id: SynthMidiConverter.RestUserEventId,
                value: e.track
            };
            return mapped;
        }
        return null;
    }
}
