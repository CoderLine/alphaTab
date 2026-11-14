import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import type { MidiEventsListener } from '@coderline/alphasynth/player/MidiEventsListener';
import { MidiEventTypeCode, MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiEvent, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { OneShotTestData } from 'test/test-helpers/OneShotTestData';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * Records every `midiEventsPlayed` batch.
 *
 * @internal
 */
class PlayedEventsRecorder implements MidiEventsListener {
    readonly batches: Array<Array<MidiEvent>> = [];

    onEvents(events: Array<MidiEvent>): void {
        this.batches.push(events);
    }

    all(): Array<MidiEvent> {
        const out: Array<MidiEvent> = [];
        for (const b of this.batches) {
            for (const e of b) {
                out.push(e);
            }
        }
        return out;
    }

    ticks(): Array<number> {
        return this.all().map((e: MidiEvent) => e.ticks);
    }

    /** `beatInBar` of every reported metronome click. */
    beats(): Array<number> {
        const out: Array<number> = [];
        for (const e of this.all()) {
            if (e.type === 'metronomeClick') {
                out.push(e.beatInBar);
            }
        }
        return out;
    }

    clear(): void {
        this.batches.splice(0, this.batches.length);
    }
}

/**
 * {@link SynthPlayer} on a real {@link SynthWorkerHandler} in one thread with
 * a 300 ms scripted sink. MIDI timing: 1 tick = 1 sample (44100 ticks per beat
 * at 1 s per beat), 4/4.
 *
 * @internal
 */
class PlayedEventsLoopback implements ISynthOutput, SynthWorkerOutput {
    static readonly rate: number = 44100;
    readonly sampleRate: number = PlayedEventsLoopback.rate;
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    readonly handler: SynthWorkerHandler = new SynthWorkerHandler();
    readonly sink: ScriptedAudioSink = ScriptedAudioSink.forMilliseconds(300, PlayedEventsLoopback.rate);
    readonly player: SynthPlayer = new SynthPlayer();
    readonly recorder: PlayedEventsRecorder = new PlayedEventsRecorder();
    private readonly _pending: Array<() => void> = [];

    constructor(codes: Array<number>) {
        this.handler.init(this.sink, PlayedEventsLoopback.rate, this);
        this.sink.attach(this.handler, this);
        this.player.connect(this);
        this.player.setMidiEventsListener(this.recorder);
        this.player.setMidiEventsFilter(MidiEventTypeCodes.buildFilter(new Int32Array(codes)));
    }

    sendMessage(msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        this.handler.handleMessage(msg);
        this.runPending();
    }

    activate(): void {}

    sendToMain(msg: AlphaSynthWorkerMessage): void {
        if (this.onMessage !== null) {
            this.onMessage(msg);
        }
    }

    scheduleMicrotask(callback: () => void): void {
        this._pending.push(callback);
    }

    scheduleTimeout(callback: () => void): void {
        this._pending.push(callback);
    }

    runPending(): void {
        let guard = 0;
        while (this._pending.length > 0 && guard < 1000) {
            this._pending.shift()!();
            guard++;
        }
    }

    /** Renders and plays `frames` frames in 441-frame (10 ms) steps. */
    play(frames: number): void {
        let left = frames;
        while (left > 0) {
            const n = left < 441 ? left : 441;
            this.runPending();
            this.sink.consume(n, null);
            this.runPending();
            left -= n;
        }
    }

    load(events: Array<MidiEvent>, durationTicks: number): void {
        this.player.loadMidi(
            events,
            PlayedEventsLoopback.tempo(),
            PlayedEventsLoopback.timeSig(),
            44100,
            durationTicks
        );
    }

    static tempo(): Array<MidiTempoEvent> {
        return [{ ticks: 0, microsecondsPerBeat: 1_000_000 }];
    }

    static timeSig(): Array<MidiTimeSigEvent> {
        return [{ ticks: 0, numerator: 4, denominatorPow: 2 }];
    }

    static notes(ticks: Array<number>): Array<MidiEvent> {
        const out: Array<MidiEvent> = [];
        for (const t of ticks) {
            out.push({ ticks: t, type: 'noteOn', channel: 0, key: 60, velocity: 100 });
            out.push({ ticks: t + 1000, type: 'noteOff', channel: 0, key: 60 });
        }
        return out;
    }
}

describe('midiEventsPlayed reports what the output played (PAR-109)', () => {
    it('reports each event once, when the output reaches it, as the loaded object', () => {
        const lb = new PlayedEventsLoopback([MidiEventTypeCode.NoteOn]);
        const events = PlayedEventsLoopback.notes([0, 22050, 44100]);
        lb.load(events, 88200);
        lb.player.play();
        lb.play(11025);
        // The worker has rendered 300 ms ahead; only the first note was heard.
        expect(lb.recorder.ticks()).toEqual([0]);
        expect(lb.recorder.all()[0]).toBe(events[0]);

        lb.play(44100);
        expect(lb.recorder.ticks()).toEqual([0, 22050, 44100]);
        expect(lb.recorder.all()[2]).toBe(events[4]);
    });

    it('honours the filter; an empty filter reports nothing', () => {
        const lb = new PlayedEventsLoopback([MidiEventTypeCode.NoteOff]);
        lb.load(PlayedEventsLoopback.notes([0, 22050]), 88200);
        lb.player.play();
        lb.play(44100);
        const all = lb.recorder.all();
        expect(all.length).toBe(2);
        expect(all.filter((e: MidiEvent) => e.type !== 'noteOff').length).toBe(0);

        lb.recorder.clear();
        lb.player.clearMidiEventsFilter();
        lb.play(44100);
        expect(lb.recorder.all().length).toBe(0);
    });

    it('reports the generated metronome clicks', () => {
        const lb = new PlayedEventsLoopback([MidiEventTypeCode.MetronomeClick]);
        lb.load([], 44100 * 5);
        lb.player.play();
        lb.play(44100 * 4 + 22050);
        expect(lb.recorder.ticks()).toEqual([0, 44100, 88200, 132300, 176400]);
        expect(lb.recorder.beats()).toEqual([0, 1, 2, 3, 0]);
        const first = lb.recorder.all()[0];
        if (first.type === 'metronomeClick') {
            expect(first.durationTicks).toBe(44100);
        }
    });

    it('reports the events after a loop restart, including those at the loop start', () => {
        const lb = new PlayedEventsLoopback([MidiEventTypeCode.NoteOn]);
        lb.load(PlayedEventsLoopback.notes([0, 22050]), 44100);
        lb.player.isLooping = true;
        lb.player.play();
        lb.play(44100 * 3 - 4410);
        expect(lb.recorder.ticks()).toEqual([0, 22050, 0, 22050, 0, 22050]);
    });

    it('a seek drops events rendered ahead but not heard', () => {
        const lb = new PlayedEventsLoopback([MidiEventTypeCode.NoteOn]);
        lb.load(PlayedEventsLoopback.notes([4410, 8820, 100000]), 441000);
        lb.player.play();
        lb.play(441);
        lb.player.seek(90000);
        lb.play(22050);
        expect(lb.recorder.ticks()).toEqual([100000]);
    });

    it('reports the song events, never the events of a one-shot', () => {
        const lb = new PlayedEventsLoopback([MidiEventTypeCode.NoteOn]);
        lb.player.loadSoundFont(OneShotTestData.bank());
        lb.load(PlayedEventsLoopback.notes([0, 4410, 8820]), 441000);
        lb.player.play();
        const oneShot: Array<MidiEvent> = [
            { ticks: 2205, type: 'noteOn', channel: 1, key: 64, velocity: 90 },
            { ticks: 6615, type: 'noteOn', channel: 1, key: 67, velocity: 90 }
        ];
        lb.player.playOneShot(
            oneShot,
            PlayedEventsLoopback.tempo(),
            PlayedEventsLoopback.timeSig(),
            44100,
            11025,
            1,
            OneShotTestData.options()
        );
        lb.play(44100);
        expect(lb.sink.oneShots.length).toBe(1);
        expect(lb.recorder.ticks()).toEqual([0, 4410, 8820]);
    });

    it('carries user events at their tick without rendering them', () => {
        const lb = new PlayedEventsLoopback([MidiEventTypeCode.UserEvent]);
        const rest: MidiEvent = { ticks: 22050, type: 'userEvent', channel: 3, id: 0xf1, value: 7 };
        lb.load([rest], 88200);
        lb.player.play();
        lb.play(11025);
        expect(lb.recorder.all().length).toBe(0);
        lb.play(22050);
        expect(lb.recorder.all()).toEqual([rest]);
        expect(lb.recorder.all()[0]).toBe(rest);
    });

    it('the midiEventsPlayed emitter delivers the same batches as the listener', () => {
        const lb = new PlayedEventsLoopback([MidiEventTypeCode.NoteOn]);
        const seen: Array<MidiEvent> = [];
        lb.player.midiEventsPlayed.on((events: Array<MidiEvent>) => {
            for (const e of events) {
                seen.push(e);
            }
        });
        lb.load(PlayedEventsLoopback.notes([0, 22050]), 88200);
        lb.player.play();
        lb.play(44100);
        expect(seen.length).toBe(2);
        expect(seen[1]).toBe(lb.recorder.all()[1]);
    });
});

describe('explicit metronome clicks (SEAM-101)', () => {
    /** A one-beat pick-up (beat 4 of 4/4) followed by one full bar, as alphaTab places them. */
    function pickUp(): Array<MidiEvent> {
        return [
            MidiSequencer.metronomeClick(0, 3, 44100),
            MidiSequencer.metronomeClick(44100, 0, 44100),
            MidiSequencer.metronomeClick(88200, 1, 44100),
            MidiSequencer.metronomeClick(132300, 2, 44100),
            MidiSequencer.metronomeClick(176400, 3, 44100)
        ];
    }

    it('play exactly the loaded clicks instead of the time-signature grid', () => {
        const lb = new PlayedEventsLoopback([MidiEventTypeCode.MetronomeClick]);
        const clicks = pickUp();
        lb.load(clicks, 220500);
        lb.player.play();
        lb.play(220500);
        const all = lb.recorder.all();
        expect(all.length).toBe(5);
        for (let i = 0; i < 5; i++) {
            expect(all[i]).toBe(clicks[i]);
        }
        // The grid would start the bar at tick 0: [0, 1, 2, 3, 0].
        expect(lb.recorder.beats()).toEqual([3, 0, 1, 2, 3]);
    });

    it('the count-in counts one bar plus the pick-up beats of the loaded clicks', () => {
        const lb = new PlayedEventsLoopback([MidiEventTypeCode.MetronomeClick]);
        lb.load(pickUp(), 220500);
        lb.player.setCountIn(1);
        lb.player.play();
        lb.play(44100 * 9 + 22050);
        // alphaTab generateCountInMidi: numerator + counter = 4 + 3 clicks, then the song's clicks.
        expect(lb.recorder.beats()).toEqual([0, 1, 2, 3, 0, 1, 2, 3, 0, 1]);
    });

    it('reference: without loaded clicks the count-in is one bar on the grid', () => {
        const lb = new PlayedEventsLoopback([MidiEventTypeCode.MetronomeClick]);
        lb.load([], 220500);
        lb.player.setCountIn(1);
        lb.player.play();
        lb.play(44100 * 6 + 22050);
        expect(lb.recorder.beats()).toEqual([0, 1, 2, 3, 0, 1, 2]);
    });

    it('metronomeClick accents beat 0 and findMetronomeClick finds the loaded clicks', () => {
        const strong = MidiSequencer.metronomeClick(0, 0, 960);
        const weak = MidiSequencer.metronomeClick(960, 1, 960);
        if (strong.type === 'metronomeClick' && weak.type === 'metronomeClick') {
            expect(strong.velocity).toBeGreaterThan(weak.velocity);
            expect(strong.key).toBe(weak.key);
        }
        const clicks = pickUp();
        expect(MidiSequencer.hasMetronomeClicks(clicks)).toBe(true);
        expect(MidiSequencer.hasMetronomeClicks(PlayedEventsLoopback.notes([0]))).toBe(false);
        const found = MidiSequencer.findMetronomeClick(clicks, PlayedEventsLoopback.timeSig(), 44100, 220500, 1);
        expect(found).not.toBeNull();
        expect(found!.tick).toBe(44100);
        expect(found!.beatInBar).toBe(0);
        expect(found!.beatsPerBar).toBe(4);
        expect(found!.intervalTicks).toBe(44100);
        const first = MidiSequencer.findMetronomeClick(clicks, PlayedEventsLoopback.timeSig(), 44100, 220500, -1);
        expect(first!.beatInBar).toBe(3);
    });
});
