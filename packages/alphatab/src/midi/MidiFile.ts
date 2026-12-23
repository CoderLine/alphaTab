import {
    AlphaTabSysExEvent,
    ControlChangeEvent,
    type MidiEvent,
    MidiEventType,
    NoteBendEvent,
    NoteEvent,
    NoteOnEvent,
    PitchBendEvent,
    ProgramChangeEvent
} from '@coderline/alphatab/midi/MidiEvent';
import { MidiUtils } from '@coderline/alphatab/midi/MidiUtils';
import { ByteBuffer } from '@coderline/alphatab/io/ByteBuffer';
import type { IWriteable } from '@coderline/alphatab/io/IWriteable';
import { IOHelper } from '@coderline/alphatab/io/IOHelper';
import { Logger } from '@coderline/alphatab/Logger';
import { SynthConstants } from '@coderline/alphatab/synth/SynthConstants';

/**
 * Lists the different midi file formats which are supported for export.
 * @public
 */
export enum MidiFileFormat {
    /**
     * A single track multi channel file (SMF Type 0)
     */
    SingleTrackMultiChannel = 0,
    /**
     * A multi track file (SMF Type 1)
     */
    MultiTrack = 1
}

/**
 * @public
 */
export class MidiTrack {
    /**
     * The name of the track. It is written into the file as UTF-8 text.
     * @since 1.10.0
     */
    public name: string = '';

    /**
     * Gets a list of midi events sorted by time.
     */
    public readonly events: MidiEvent[] = [];

    /**
     * Adds the given midi event a the correct time position into the file.
     */
    public addEvent(e: MidiEvent): void {
        if (this.events.length === 0 || e.tick >= this.events[this.events.length - 1].tick) {
            this.events.push(e);
        } else {
            let insertPos: number = this.events.length;
            while (insertPos > 0) {
                const prevItem: MidiEvent = this.events[insertPos - 1];
                if (prevItem.tick > e.tick) {
                    insertPos--;
                } else {
                    break;
                }
            }
            this.events.splice(insertPos, 0, e);
        }
    }

    /**
     * Writes the midi track as binary into the given stream.
     * @returns The stream to write to.
     */
    public writeTo(s: IWriteable): void {
        this.writeWithChannels(s, MidiFile.assignChannels([this]));
    }

    /**
     * @internal
     */
    public writeWithChannels(s: IWriteable, channels: Map<number, number>): void {
        // build track data first
        const trackData: ByteBuffer = ByteBuffer.empty();
        if (this.name.length > 0) {
            const name = IOHelper.stringToBytes(this.name);
            trackData.write(new Uint8Array([0x00, 0xff, 0x03]), 0, 3);
            MidiFile.writeVariableInt(trackData, name.length);
            trackData.write(name, 0, name.length);
        }

        let previousTick: number = 0;
        for (const midiEvent of this._eventsToWrite(channels)) {
            const tick: number = Math.round(midiEvent.tick);
            MidiFile.writeVariableInt(trackData, tick - previousTick);
            previousTick = tick;

            const start: number = trackData.length;
            midiEvent.writeTo(trackData);
            const channel: number = MidiFile.channelOf(midiEvent);
            if (channel >= 0) {
                const buffer: Uint8Array = trackData.getBuffer();
                buffer[start] = (buffer[start] & 0xf0) | channels.get(channel)!;
            }
        }

        // end of track
        const endTick: number = this.events.length > 0 ? Math.round(this.events[this.events.length - 1].tick) : 0;
        MidiFile.writeVariableInt(trackData, endTick - previousTick);
        trackData.write(new Uint8Array([0xff, 0x2f, 0x00]), 0, 3);

        // magic number "MTrk" (0x4D54726B)
        const b = new Uint8Array([0x4d, 0x54, 0x72, 0x6b]);
        s.write(b, 0, b.length);
        // size as integer
        const data: Uint8Array = trackData.toArray();
        IOHelper.writeInt32BE(s, data.length);
        s.write(data, 0, data.length);
    }

    /**
     * The events which belong into a Standard MIDI File. Notes which started on an earlier tick end before the other
     * events of a tick, otherwise they would silence a new note of the same key.
     */
    private _eventsToWrite(channels: Map<number, number>): MidiEvent[] {
        const events: MidiEvent[] = [];
        const noteStarts = new Map<number, number[]>();
        let currentTick = 0;
        let currentTickIndex = 0;
        for (const e of this.events) {
            const channel = MidiFile.channelOf(e);
            const isSilent = channel >= 0 && !channels.has(channel);
            if (isSilent || e instanceof AlphaTabSysExEvent || e.type === MidiEventType.EndOfTrack) {
                continue;
            }

            const tick = Math.round(e.tick);
            if (tick !== currentTick) {
                currentTick = tick;
                currentTickIndex = events.length;
            }

            if (e instanceof NoteEvent) {
                const note = channels.get(channel)! * 128 + e.noteKey;
                if (!noteStarts.has(note)) {
                    noteStarts.set(note, []);
                }
                const starts = noteStarts.get(note)!;
                if (e instanceof NoteOnEvent) {
                    starts.push(tick);
                } else if (starts.length > 0 && starts.shift()! < tick) {
                    events.splice(currentTickIndex, 0, e);
                    currentTickIndex++;
                    continue;
                }
            }
            events.push(e);
        }
        return events;
    }
}

/**
 * Represents a MIDI file, for example the one alphaTab generates from a score.
 * It can be played with the player of the API ({@link IAlphaSynth.loadMidiFile})
 * or written as a standard MIDI file.
 * @public
 */
export class MidiFile {
    /**
     * Gets or sets the midi file format to use.
     */
    public format: MidiFileFormat = MidiFileFormat.SingleTrackMultiChannel;

    /**
     * Gets or sets the division per quarter notes.
     */
    public division: number = MidiUtils.QuarterTime;

    /**
     * An indicator by how many midi-ticks the song contents are shifted.
     * Grace beats at start might require a shift for the first beat to start at 0.
     * This information can be used to translate back the player time axis to the music notation.
     */
    public tickShift: number = 0;

    /**
     * Gets a list of midi events sorted by time.
     */
    public get events(): MidiEvent[] {
        if (this.tracks.length === 1) {
            return this.tracks[0].events;
        }
        // merge the (already sorted) tracks. this keeps the order of events on the same tick
        // (sorting would not guarantee this on all platforms)
        const events: MidiEvent[] = [];
        const positions: number[] = this.tracks.map(_ => 0);
        while (true) {
            let nextTrack = -1;
            let nextTick = 0;
            for (let i = 0; i < this.tracks.length; i++) {
                const trackEvents = this.tracks[i].events;
                if (positions[i] < trackEvents.length) {
                    const tick = trackEvents[positions[i]].tick;
                    if (nextTrack === -1 || tick < nextTick) {
                        nextTrack = i;
                        nextTick = tick;
                    }
                }
            }

            if (nextTrack === -1) {
                break;
            }

            events.push(this.tracks[nextTrack].events[positions[nextTrack]]);
            positions[nextTrack]++;
        }
        return events;
    }

    /**
     * Gets a list of midi tracks.
     */
    public readonly tracks: MidiTrack[] = [];

    private _ensureTracks(trackCount: number) {
        while (this.tracks.length < trackCount) {
            this.tracks.push(new MidiTrack());
        }
    }

    /**
     * Adds the given midi event a the correct time position into the file.
     */
    public addEvent(e: MidiEvent): void {
        if (this.format === MidiFileFormat.SingleTrackMultiChannel) {
            this._ensureTracks(1);
            this.tracks[0].addEvent(e);
        } else {
            this._ensureTracks(e.track + 1);
            this.tracks[e.track].addEvent(e);
        }
    }

    /**
     * Writes the midi file into a binary format.
     * @returns The binary midi file.
     */
    public toBinary(): Uint8Array {
        const data: ByteBuffer = ByteBuffer.empty();
        this.writeTo(data);
        return data.toArray();
    }

    /**
     * Writes the midi file as binary into the given stream.
     * @returns The stream to write to.
     */
    public writeTo(s: IWriteable): void {
        // magic number "MThd" (0x4D546864)
        const b: Uint8Array = new Uint8Array([0x4d, 0x54, 0x68, 0x64]);
        s.write(b, 0, b.length);
        // Header Length 6 (0x00000006)
        IOHelper.writeInt32BE(s, 6);
        // format (single multi channel track)
        IOHelper.writeInt16BE(s, this.format as number);
        // number of tracks (1)
        IOHelper.writeInt16BE(s, this.tracks.length);
        // division
        IOHelper.writeInt16BE(s, this.division);

        const channels = MidiFile.assignChannels(this.tracks);
        for (const track of this.tracks) {
            track.writeWithChannels(s, channels);
        }
    }

    /**
     * Gets the channel the event belongs to, or -1 if it applies to all channels.
     * @internal
     */
    public static channelOf(e: MidiEvent): number {
        if (e instanceof NoteEvent) {
            return e.channel;
        }
        if (e instanceof ControlChangeEvent) {
            return e.channel;
        }
        if (e instanceof ProgramChangeEvent) {
            return e.channel;
        }
        if (e instanceof PitchBendEvent) {
            return e.channel;
        }
        if (e instanceof NoteBendEvent) {
            return e.channel;
        }
        return -1;
    }

    /**
     * Assigns the channels of the events to the 16 channels of a Standard MIDI File. Channels without notes are
     * left out, only a track without any notes keeps its first channel.
     * @internal
     */
    public static assignChannels(tracks: MidiTrack[]): Map<number, number> {
        const mainChannels = new Map<number, number>();
        const noteChannels = new Map<number, number>();
        for (const track of tracks) {
            for (const e of track.events) {
                const channel = MidiFile.channelOf(e);
                if (channel >= 0 && !mainChannels.has(e.track)) {
                    mainChannels.set(e.track, channel);
                }
                if (e instanceof NoteOnEvent && !noteChannels.has(channel)) {
                    noteChannels.set(channel, e.track);
                }
            }
        }
        for (const [channel, track] of noteChannels) {
            if (!noteChannels.has(mainChannels.get(track)!)) {
                mainChannels.set(track, channel);
            }
        }

        const fileChannels = new Map<number, number>();
        const keepNumbers =
            Array.from(mainChannels.values()).every(c => c < 16) && Array.from(noteChannels.keys()).every(c => c < 16);
        let melodicCount = 0;
        const assign = (channel: number, sharedChannel: number) => {
            if (fileChannels.has(channel)) {
                return;
            }
            if (keepNumbers || channel % 16 === SynthConstants.PercussionChannel) {
                fileChannels.set(channel, channel % 16);
            } else if (sharedChannel >= 0 && melodicCount >= 15) {
                fileChannels.set(channel, sharedChannel);
            } else {
                const melodic = melodicCount % 15;
                fileChannels.set(channel, melodic < SynthConstants.PercussionChannel ? melodic : melodic + 1);
                melodicCount++;
            }
        };

        // every track gets its main channel first, the channels of bent notes share it if none is left
        for (const channel of mainChannels.values()) {
            assign(channel, -1);
        }
        if (melodicCount > 15) {
            Logger.warning('Midi', 'There are more tracks than MIDI channels, some tracks share a channel in the file');
        }
        for (const [channel, track] of noteChannels) {
            assign(channel, fileChannels.get(mainChannels.get(track)!)!);
        }
        return fileChannels;
    }

    public static writeVariableInt(s: IWriteable, value: number): void {
        const array: Uint8Array = new Uint8Array(4);
        let n: number = 0;
        do {
            array[n++] = value & 0x7f;
            value >>= 7;
        } while (value > 0);
        while (n > 0) {
            n--;
            if (n > 0) {
                s.writeByte(array[n] | 0x80);
            } else {
                s.writeByte(array[n]);
            }
        }
    }
}
