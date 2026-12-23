import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { IOHelper } from '@coderline/alphatab/io/IOHelper';
import type { IWriteable } from '@coderline/alphatab/io/IWriteable';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { ControllerType } from '@coderline/alphatab/midi/ControllerType';
import {
    ControlChangeEvent,
    MidiEvent,
    MidiEventType,
    NoteBendEvent,
    NoteOffEvent,
    NoteOnEvent,
    PitchBendEvent,
    ProgramChangeEvent
} from '@coderline/alphatab/midi/MidiEvent';
import { MidiFile, MidiFileFormat } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import type { Score } from '@coderline/alphatab/model/Score';
import { Settings } from '@coderline/alphatab/Settings';
import { SynthConstants } from '@coderline/alphatab/synth/SynthConstants';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

/**
 * A message of a written file. Meta events have the status `0xff` and their type as `data1`.
 * @internal
 */
class SmfMessage {
    public tick: number = 0;
    public status: number = 0;
    public data1: number = 0;
    public data2: number = 0;

    public get isNoteOn(): boolean {
        return (this.status & 0xf0) === 0x90;
    }

    public get channel(): number {
        return this.status & 0x0f;
    }

    public toString(): string {
        return `${this.tick}: ${this.status.toString(16)} ${this.data1} ${this.data2}`;
    }
}

/**
 * @internal
 */
class SmfTrack {
    public name: string = '';
    public messages: SmfMessage[] = [];

    /**
     * The sorted channels of the notes.
     */
    public noteChannels(): number[] {
        const channels: number[] = [];
        for (const m of this.messages) {
            if (m.isNoteOn && !channels.includes(m.channel)) {
                channels.push(m.channel);
            }
        }
        channels.sort((a, b) => a - b);
        return channels;
    }

    public describe(kind: number): string {
        return this.messages
            .filter(m => (m.status & 0xf0) === kind)
            .map(m => m.toString())
            .join(', ');
    }
}

/**
 * Reads the files alphaTab writes: no running status, no system exclusive messages.
 * @internal
 */
class SmfReader {
    public format: number = 0;
    public tracks: SmfTrack[] = [];
    /**
     * What a strict reader would reject.
     */
    public errors: string[] = [];

    private _data: Uint8Array;
    private _position: number = 0;

    public constructor(data: Uint8Array) {
        this._data = data;
        this._position = 8;
        this.format = this._readInt(2);
        const trackCount = this._readInt(2);
        this._position += 2;
        for (let i = 0; i < trackCount; i++) {
            this._position += 4;
            this._readTrack(this._position + 4 + this._readInt(4));
        }
        if (this._position !== data.length) {
            this.errors.push(`${data.length - this._position} bytes left`);
        }
    }

    private _readInt(bytes: number): number {
        let value = 0;
        for (let i = 0; i < bytes; i++) {
            value = value * 256 + this._data[this._position++];
        }
        return value;
    }

    private _readVariableInt(): number {
        let value = 0;
        while (this._data[this._position] >= 0x80) {
            value = value * 128 + (this._data[this._position++] - 0x80);
        }
        return value * 128 + this._data[this._position++];
    }

    private _readDataByte(): number {
        const value = this._data[this._position++];
        if (value > 127) {
            this.errors.push(`data byte ${value}`);
        }
        return value;
    }

    private _readTrack(endPosition: number): void {
        const track = new SmfTrack();
        this.tracks.push(track);
        let tick = 0;
        let ended = false;
        while (this._position < endPosition && this.errors.length === 0) {
            if (ended) {
                this.errors.push('event after the end of the track');
            }
            const message = new SmfMessage();
            tick += this._readVariableInt();
            message.tick = tick;
            message.status = this._data[this._position++];
            if (message.status === 0xff) {
                message.data1 = this._data[this._position++];
                const length = this._readVariableInt();
                if (message.data1 === 0x03) {
                    const text = this._data.subarray(this._position, this._position + length);
                    track.name = IOHelper.toString(text, 'utf-8');
                }
                this._position += length;
                ended = message.data1 === 0x2f;
            } else if (message.status < 0x80 || message.status >= 0xf0) {
                this.errors.push(`status ${message.status}`);
            } else {
                message.data1 = this._readDataByte();
                const kind = message.status & 0xf0;
                if (kind !== 0xc0) {
                    message.data2 = this._readDataByte();
                }
            }
            track.messages.push(message);
        }
        if (!ended) {
            this.errors.push('no end of the track');
        }
    }
}

/**
 * @internal
 */
class CustomMidiEvent extends MidiEvent {
    public constructor(track: number, tick: number) {
        super(track, tick, MidiEventType.TimeSignature);
    }

    public override writeTo(s: IWriteable): void {
        // a marker with the text "A"
        s.writeByte(0xff);
        s.writeByte(0x06);
        s.writeByte(0x01);
        s.writeByte(0x41);
    }
}

describe('MidiFileTest', () => {
    const melodicChannels: number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];

    function generate(score: Score, format: MidiFileFormat, smf1Mode: boolean = false): MidiFile {
        const midi = new MidiFile();
        midi.format = format;
        new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi, smf1Mode)).generate();
        return midi;
    }

    function read(midi: MidiFile): SmfReader {
        const file = new SmfReader(midi.toBinary());
        expect(file.errors.join(', ')).toBe('');
        return file;
    }

    /**
     * Tracks with a plain and optionally a bent note, after them a drum track.
     */
    function songWith(melodicTracks: number, bentTracks: number, drums: boolean): Score {
        let tex = '';
        for (let i = 0; i < melodicTracks; i++) {
            tex += `\\track "T${i}" 3.3.4 ${i < bentTracks ? '5.3{b (0 4)}' : '5.3'} r r\n`;
        }
        if (drums) {
            tex += '\\track "Drums" \\instrument "percussion" :4 36 38 36 38\n';
        }
        return ScoreLoader.loadAlphaTex(tex);
    }

    function handBuilt(events: MidiEvent[]): MidiFile {
        const midi = new MidiFile();
        for (const e of events) {
            midi.addEvent(e);
        }
        return midi;
    }

    it('gives every track its own channel', () => {
        const midi = generate(songWith(12, 0, true), MidiFileFormat.MultiTrack);
        const channels = read(midi).tracks.map(t => t.noteChannels().join(' '));
        expect(channels.join(',')).toBe('0,1,2,3,4,5,6,7,8,10,11,12,9');

        // the channels of the events do not change
        const noteChannels: number[] = [];
        for (const e of midi.events) {
            if (e instanceof NoteOnEvent && e.track === 11) {
                noteChannels.push(e.channel);
            }
        }
        expect(noteChannels.length).toBe(2);
        expect(noteChannels[0]).toBeGreaterThan(15);
    });

    it('gives bent notes a channel of their own as long as there are free ones', () => {
        const tracks = read(generate(songWith(12, 5, true), MidiFileFormat.MultiTrack)).tracks;
        const channels = tracks.map(t => t.noteChannels().join(' '));
        expect(channels.join(',')).toBe('0 13,1 14,2 15,3,4,5,6,7,8,10,11,12,9');
        expect(tracks[3].messages.filter(m => m.status === 0xe3).length).toBeGreaterThan(2);
    });

    it('shares channels between more than 15 melodic tracks', () => {
        const file = read(generate(songWith(20, 20, true), MidiFileFormat.MultiTrack));
        for (let i = 0; i < 20; i++) {
            expect(file.tracks[i].noteChannels(), `${i}`).toEqual([melodicChannels[i % 15]]);
        }
        expect(file.tracks[20].noteChannels()).toEqual([9]);
    });

    it('keeps the numbers up to 15 and leaves out channels without notes', () => {
        const file = read(generate(songWith(3, 1, true), MidiFileFormat.MultiTrack));
        expect(file.tracks.map(t => t.noteChannels().join(' ')).join(',')).toBe('0 1,2,4,9');
        expect(file.tracks[1].messages.some(m => m.status < 0xf0 && m.channel !== 2)).toBe(false);
    });

    it('keeps the first channel of a track without notes', () => {
        const file = read(generate(ScoreLoader.loadAlphaTex('r.1'), MidiFileFormat.MultiTrack));
        expect(file.tracks[0].noteChannels().length).toBe(0);
        expect(file.tracks[0].describe(0xc0)).toBe('0: c0 25 0');
    });

    it('keeps a channel which several tracks share', () => {
        const score = songWith(3, 0, false);
        for (const index of [0, 2]) {
            score.tracks[index].playbackInfo.primaryChannel = 40;
            score.tracks[index].playbackInfo.secondaryChannel = 40;
        }
        const file = read(generate(score, MidiFileFormat.MultiTrack));
        expect(file.tracks.map(t => t.noteChannels().join(' ')).join(',')).toBe('0,1,0');
    });

    it('writes the same file for both handler modes', () => {
        const score = songWith(5, 5, true);
        for (const format of [MidiFileFormat.SingleTrackMultiChannel, MidiFileFormat.MultiTrack]) {
            const events = generate(score, format, false);
            const smf1Events = generate(score, format, true);
            expect(events.events.length).toBeGreaterThan(smf1Events.events.length);
            expect(events.toBinary()).toEqual(smf1Events.toBinary());
        }
    });

    it('writes the highest bend as the highest pitch', () => {
        const file = read(
            handBuilt([
                new NoteOnEvent(0, 0, 0, 60, 100),
                new PitchBendEvent(0, 10, 0, SynthConstants.MaxPitchWheel),
                new NoteBendEvent(0, 20, 0, 60, SynthConstants.MaxPitchWheel20 / 2),
                new NoteBendEvent(0, 30, 0, 60, SynthConstants.MaxPitchWheel20),
                new NoteOffEvent(0, 40, 0, 60, 100)
            ])
        );
        expect(file.tracks[0].describe(0xe0)).toBe('10: e0 127 127, 20: e0 0 64, 30: e0 127 127');
    });

    it('ends a note before the same key starts again', () => {
        const midi = handBuilt([
            new NoteOnEvent(0, 0, 0, 60, 100),
            new NoteOnEvent(0, 100, 0, 60, 90),
            new NoteOffEvent(0, 100, 0, 60, 100),
            new NoteOffEvent(0, 200, 0, 60, 90)
        ]);
        const notes = read(midi).tracks[0].messages.filter(m => m.status !== 0xff);
        expect(notes.map(m => m.toString()).join(', ')).toBe(
            '0: 90 60 100, 100: 80 60 100, 100: 90 60 90, 200: 80 60 90'
        );
    });

    it('keeps notes without a length and all ends of overlapping notes', () => {
        const midi = handBuilt([
            new NoteOnEvent(0, 0, 0, 60, 100),
            new NoteOnEvent(0, 50, 0, 60, 90),
            new NoteOnEvent(0, 100, 0, 60, 1),
            new NoteOffEvent(0, 100, 0, 60, 1),
            new NoteOffEvent(0, 100, 0, 60, 100),
            new NoteOffEvent(0, 200, 0, 60, 90)
        ]);
        const statuses = read(midi)
            .tracks[0].messages.filter(m => m.status !== 0xff)
            .map(m => `${m.tick} ${m.status.toString(16)}`);
        expect(statuses.join(', ')).toBe('0 90, 50 90, 100 80, 100 80, 100 90, 200 80');
    });

    it('rounds the position of every event on its own', () => {
        const events: MidiEvent[] = [];
        for (let i = 0; i < 9; i++) {
            events.push(new NoteOnEvent(0, (i * 320) / 3, 0, 60, 100));
            events.push(new NoteOffEvent(0, ((i + 1) * 320) / 3, 0, 60, 100));
        }
        const file = read(handBuilt(events));
        const ticks = file.tracks[0].messages.filter(m => m.isNoteOn).map(m => m.tick);
        expect(ticks).toEqual([0, 107, 213, 320, 427, 533, 640, 747, 853]);
    });

    it('writes the track names as UTF-8 into files with several tracks', () => {
        const score = ScoreLoader.loadAlphaTex('\\track "Flügel 琴" C4 \\track "" C4');
        const midi = generate(score, MidiFileFormat.MultiTrack);
        expect(midi.tracks[0].name).toBe('Flügel 琴');
        const file = read(midi);
        expect(file.format).toBe(1);
        expect(file.tracks[0].name).toBe('Flügel 琴');
        expect(file.tracks[0].messages[0].data1).toBe(0x03);

        const single = read(generate(score, MidiFileFormat.SingleTrackMultiChannel));
        expect(single.format).toBe(0);
        expect(single.tracks.length).toBe(1);
        expect(single.tracks[0].name).toBe('');
    });

    it('ends the tracks of a file built by hand', () => {
        const midi = new MidiFile();
        midi.format = MidiFileFormat.MultiTrack;
        midi.addEvent(new ProgramChangeEvent(1, 0, 3, 12));
        midi.addEvent(new ControlChangeEvent(1, 0, 3, ControllerType.VolumeCoarse, 90));
        midi.addEvent(new NoteOnEvent(1, 0, 3, 60, 100));
        midi.addEvent(new NoteOffEvent(1, 960, 3, 60, 100));
        const tracks = read(midi).tracks;
        expect(tracks.map(t => t.messages.map(m => m.toString()).join(', '))).toEqual([
            '0: ff 47 0',
            '0: c3 12 0, 0: b3 7 90, 0: 93 60 100, 960: 83 60 100, 960: ff 47 0'
        ]);
    });

    it('writes custom events', () => {
        const midi = generate(songWith(1, 0, false), MidiFileFormat.MultiTrack);
        midi.addEvent(new CustomMidiEvent(0, 960));
        const markers = read(midi).tracks[0].messages.filter(m => m.status === 0xff && m.data1 === 0x06);
        expect(markers.length).toBe(1);
        expect(markers[0].tick).toBe(960);
    });

    it('writes valid files for all test scores', async () => {
        const folders = [
            'audio',
            'guitarpro3',
            'guitarpro4',
            'guitarpro5',
            'guitarpro6',
            'guitarpro7',
            'guitarpro8',
            'musicxml4',
            'musicxml-testsuite',
            'tabledit'
        ];
        const errors: string[] = [];
        let scores = 0;
        for (const folder of folders) {
            for (const name of await TestPlatform.listDirectory(`test-data/${folder}`)) {
                if (name.endsWith('.png')) {
                    continue;
                }
                const data = await TestPlatform.loadFile(`test-data/${folder}/${name}`);
                let score: Score;
                try {
                    score = ScoreLoader.loadScoreFromBytes(data);
                } catch {
                    // not a score, or a file for error tests
                    continue;
                }
                scores++;
                const file = new SmfReader(generate(score, MidiFileFormat.MultiTrack).toBinary());
                for (const error of file.errors) {
                    errors.push(`${folder}/${name}: ${error}`);
                }

                const owners = new Map<number, number>();
                let melodicTracks = 0;
                let shared = '';
                for (let i = 0; i < file.tracks.length; i++) {
                    const channels = file.tracks[i].noteChannels().filter(c => c !== SynthConstants.PercussionChannel);
                    if (channels.length > 0) {
                        melodicTracks++;
                    }
                    for (const channel of channels) {
                        if (owners.has(channel)) {
                            shared = `the tracks ${owners.get(channel)!} and ${i} share the channel ${channel}`;
                        }
                        owners.set(channel, i);
                    }
                }
                if (shared && melodicTracks <= 15) {
                    errors.push(`${folder}/${name}: ${shared}`);
                }
            }
        }
        expect(errors.join('\n')).toBe('');
        expect(scores).toBeGreaterThan(250);
    });
});
