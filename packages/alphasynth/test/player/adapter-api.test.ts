import type { PlayerStateChangedEventArgs } from '@coderline/alphasynth/player/events/PlayerStateChangedEventArgs';
import type { MidiEvent, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { PlayerState } from '@coderline/alphasynth/player/PlayerState';
import { type PlaybackPosition, SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { HostedHandlerOutput } from 'test/test-helpers/HostedHandlerOutput';
import { OneShotTestData } from 'test/test-helpers/OneShotTestData';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * A {@link SynthPlayer} wired to a real {@link SynthWorkerHandler} in one
 * thread: replies reach the player synchronously, scheduled render and report
 * callbacks run when the test drives the consumer.
 *
 * @internal
 */
class AdapterApiLoopback implements SynthWorkerOutput {
    static readonly rate: number = 44100;
    readonly handler: SynthWorkerHandler = new SynthWorkerHandler();
    readonly sink: ScriptedAudioSink = ScriptedAudioSink.forMilliseconds(300, AdapterApiLoopback.rate);
    readonly player: SynthPlayer = new SynthPlayer();
    readonly hosted: HostedHandlerOutput;
    private readonly _pending: Array<() => void> = [];

    constructor() {
        this.hosted = new HostedHandlerOutput(this.handler, AdapterApiLoopback.rate);
        this.hosted.scheduler = this;
        this.handler.init(this.sink, AdapterApiLoopback.rate, this.hosted);
        this.sink.attach(this.handler, this.hosted);
        this.player.connect(this.hosted.playerOutput);
    }

    sendToMain(_msg: AlphaSynthWorkerMessage): void {}

    /** The host's messages towards the player, in order. */
    get replies(): Array<AlphaSynthWorkerMessage> {
        return this.hosted.messages;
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

    /** Renders and plays `frames` frames in 512-frame steps. */
    play(frames: number): void {
        let left = frames;
        while (left > 0) {
            const n = left < 512 ? left : 512;
            this.runPending();
            this.sink.consume(n, null);
            this.runPending();
            left -= n;
        }
    }

    count(cmd: string): number {
        return this.replies.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd).length;
    }

    /** The handler's replies with command `cmd`, also those the host consumes. */
    rendererCount(cmd: string): number {
        return this.hosted.replies.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd).length;
    }

    /** 1 tick = 1 sample at 44100 ticks per beat and 1 s per beat, unless a tempo map is given. */
    load(events: Array<MidiEvent>, tempoMap: Array<MidiTempoEvent>, durationTicks: number): void {
        this.player.loadMidi(events, tempoMap, AdapterApiLoopback.timeSig(), 44100, durationTicks);
    }

    static timeSig(): Array<MidiTimeSigEvent> {
        return [{ ticks: 0, numerator: 4, denominatorPow: 2 }];
    }

    static unitTempo(): Array<MidiTempoEvent> {
        return [{ ticks: 0, microsecondsPerBeat: 1_000_000 }];
    }

    static note(): Array<MidiEvent> {
        return [
            { ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
            { ticks: 4410, type: 'noteOff', channel: 0, key: 60 }
        ];
    }
}

describe('PlayerState values (PAR-121)', () => {
    it('pins Paused = 0 and Playing = 1, the values alphaTab compares across the adapter', () => {
        expect(PlayerState.Paused as number).toBe(0);
        expect(PlayerState.Playing as number).toBe(1);
    });
});

describe('SynthPlayer load info and time seek (SEAM-104)', () => {
    // 120 BPM for the first two beats (960 ticks per beat), then 60 BPM.
    const tempoMap: Array<MidiTempoEvent> = [
        { ticks: 0, microsecondsPerBeat: 500_000 },
        { ticks: 1920, microsecondsPerBeat: 1_000_000 }
    ];

    it('midiLoaded carries end tick, end time and start tempo; late subscribers get loadedMidiInfo', () => {
        const lb = new AdapterApiLoopback();
        const infos: Array<PlaybackPosition> = [];
        lb.player.midiLoaded.on((info: PlaybackPosition) => {
            infos.push(info);
        });
        lb.player.loadMidi([], tempoMap, [{ ticks: 0, numerator: 4, denominatorPow: 2 }], 960, 3840);

        expect(infos.length).toBe(1);
        // 1920 ticks at 120 BPM = 1000 ms, 1920 ticks at 60 BPM = 2000 ms.
        expect(infos[0].endTick).toBe(3840);
        expect(infos[0].endTime).toBeCloseTo(3000, 6);
        expect(infos[0].currentTick).toBe(0);
        expect(infos[0].currentTime).toBe(0);
        expect(infos[0].isSeek).toBe(false);
        expect(infos[0].originalTempo).toBeCloseTo(120, 9);
        expect(infos[0].modifiedTempo).toBeCloseTo(120, 9);
        expect(lb.player.loadedMidiInfo).toBe(infos[0]);

        const late: Array<PlaybackPosition> = [];
        lb.player.midiLoaded.on((info: PlaybackPosition) => {
            late.push(info);
        });
        expect(late.length).toBe(1);
        expect(late[0].endTick).toBe(3840);
    });

    it('end time and modified tempo follow the playback speed at load', () => {
        const lb = new AdapterApiLoopback();
        lb.player.setPlaybackSpeed(0.5);
        lb.player.loadMidi([], tempoMap, [{ ticks: 0, numerator: 4, denominatorPow: 2 }], 960, 3840);
        const info = lb.player.loadedMidiInfo!;
        expect(info.endTime).toBeCloseTo(6000, 6);
        expect(info.originalTempo).toBeCloseTo(120, 9);
        expect(info.modifiedTempo).toBeCloseTo(60, 9);
    });

    it('seekTime converts listened milliseconds through the tempo map', () => {
        const lb = new AdapterApiLoopback();
        lb.player.loadMidi([], tempoMap, [{ ticks: 0, numerator: 4, denominatorPow: 2 }], 960, 3840);

        // 1000 ms reach tick 1920, the next 500 ms at 60 BPM add 480 ticks.
        lb.player.seekTime(1500);
        expect(lb.player.tickPosition).toBe(2400);
        expect(lb.player.timePosition).toBeCloseTo(1500, 6);
        expect(lb.player.currentPosition.isSeek).toBe(true);

        lb.player.seekTime(500);
        expect(lb.player.tickPosition).toBe(960);
    });

    it('seekTime is in listened time at the playback speed', () => {
        const lb = new AdapterApiLoopback();
        lb.player.loadMidi([], tempoMap, [{ ticks: 0, numerator: 4, denominatorPow: 2 }], 960, 3840);
        lb.player.setPlaybackSpeed(2);
        // 750 ms listened at speed 2 = 1500 ms of song time.
        lb.player.seekTime(750);
        expect(lb.player.tickPosition).toBe(2400);
        expect(lb.player.timePosition).toBeCloseTo(750, 6);
    });

    it('seek and seekTime update the mirror before the worker answers', () => {
        const player = new SynthPlayer();
        player.seek(1234);
        expect(player.tickPosition).toBe(1234);
        expect(player.currentPosition.isSeek).toBe(true);
        player.seekTime(250);
        expect(player.timePosition).toBe(250);
        player.seek(-5);
        expect(player.tickPosition).toBe(0);
    });
});

describe('SynthPlayer one-shots (SEAM-107)', () => {
    it('a one-shot leaves the state, the position and the play() decision of the song alone', () => {
        const lb = new AdapterApiLoopback();
        lb.player.loadSoundFont(OneShotTestData.bank());
        lb.load(AdapterApiLoopback.note(), AdapterApiLoopback.unitTempo(), 441000);
        lb.player.play();
        lb.play(22050);
        expect(lb.player.state).toBe(PlayerState.Playing);
        const states: Array<PlayerState> = [];
        lb.player.stateChanged.on((e: PlayerStateChangedEventArgs) => {
            states.push(e.state);
        });
        states.splice(0, states.length);
        const tickBefore = lb.player.tickPosition;

        lb.player.playOneShot(
            AdapterApiLoopback.note(),
            AdapterApiLoopback.unitTempo(),
            AdapterApiLoopback.timeSig(),
            44100,
            22050,
            1,
            OneShotTestData.options()
        );
        expect(lb.player.state).toBe(PlayerState.Playing);
        expect(lb.player.play()).toBe(false);
        lb.play(44100);
        expect(lb.rendererCount('alphasynth.oneShotStarted')).toBe(1);
        expect(lb.sink.oneShots.length).toBe(1);
        expect(states.length).toBe(0);
        expect(lb.player.state).toBe(PlayerState.Playing);
        expect(lb.player.tickPosition).toBeGreaterThan(tickBefore + 22050);
    });

    it('a one-shot while paused does not start the song', () => {
        const lb = new AdapterApiLoopback();
        lb.player.loadSoundFont(OneShotTestData.bank());
        lb.load(AdapterApiLoopback.note(), AdapterApiLoopback.unitTempo(), 441000);
        lb.player.playOneShot(
            AdapterApiLoopback.note(),
            AdapterApiLoopback.unitTempo(),
            AdapterApiLoopback.timeSig(),
            44100,
            22050,
            1,
            OneShotTestData.options()
        );
        lb.play(44100);
        expect(lb.rendererCount('alphasynth.oneShotStarted')).toBe(1);
        expect(lb.count('alphasynth.stateChanged')).toBe(0);
        expect(lb.player.state).toBe(PlayerState.Paused);
        expect(lb.player.tickPosition).toBe(0);
        expect(lb.player.play()).toBe(true);
    });
});
