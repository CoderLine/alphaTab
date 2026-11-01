import type { PlaybackRangeChangedEventArgs } from '@coderline/alphasynth/player/events/PlaybackRangeChangedEventArgs';
import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * Transport-level parity gaps against alphaTab's `AlphaSynthBase`
 * (alphaTab develop a89101c25, packages/alphatab/src/synth/AlphaSynth.ts).
 * Each test asserts the alphaTab contract.
 */

/**
 * @record
 *
 * @internal
 */
interface Rig {
    handler: SynthWorkerHandler;
    output: GapMockOutput;
    reader: ScriptedAudioSink;
}

/** @internal */
class GapMockOutput implements SynthWorkerOutput {
    messages: Array<AlphaSynthWorkerMessage> = [];
    private _pending: Array<() => void> = [];

    sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.messages.push(msg);
    }

    scheduleMicrotask(callback: () => void): void {
        this._pending.push(callback);
    }

    scheduleTimeout(callback: () => void): void {
        this._pending.push(callback);
    }

    drain(): void {
        let iterations = 0;
        while (this._pending.length > 0 && iterations < 500) {
            const cb = this._pending.shift()!;
            cb();
            iterations++;
        }
    }

    ofType(cmd: string): Array<AlphaSynthWorkerMessage> {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd);
    }
}

/** @internal */
class GapSentOutput implements ISynthOutput {
    readonly sampleRate: number = 44100;
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    sent: Array<AlphaSynthWorkerMessage> = [];
    sendMessage(msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        this.sent.push(msg);
    }
    activate(): void {}
    receive(msg: AlphaSynthWorkerMessage): void {
        this.onMessage?.(msg);
    }
}

/** @internal */
class GapHelpers {
    static readonly sampleRate: number = 44100;

    /** 1 tick = 1 sample (ticksPerBeat 44100 at 60 BPM); one note, `durationTicks` long. */
    static setup(durationTicks: number): Rig {
        const handler = new SynthWorkerHandler();
        const output = new GapMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(1000, GapHelpers.sampleRate);
        handler.init(reader, GapHelpers.sampleRate, output);
        reader.attach(handler, output);
        const events: Array<MidiEvent> = [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }];
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: durationTicks
        });
        output.messages.splice(0, output.messages.length);
        return { handler: handler, output: output, reader: reader };
    }

    /** Renders and consumes ~100 ms per iteration, like the AudioWorklet. Returns total frames consumed. */
    static drive(rig: Rig, iterations: number, consumedSoFar: number, until: () => boolean): number {
        const chunkFrames = Math.round(GapHelpers.sampleRate * 0.1);
        let total = consumedSoFar;
        for (let i = 0; i < iterations && !until(); i++) {
            rig.handler.requestRender();
            rig.output.drain();
            const available = rig.reader.availableForRead();
            if (available > 0) {
                const floats = Math.min(available, chunkFrames * 2);
                const buf = new Float32Array(floats);
                rig.reader.read(buf, floats);
                total += floats / 2;
            }
        }
        return total;
    }

    static lastPositionTick(rig: Rig): number {
        const pos = rig.output.ofType('alphasynth.positionUpdate');
        const last = pos[pos.length - 1];
        return last.cmd === 'alphasynth.positionUpdate' ? last.currentTick : -1;
    }

    static never(): boolean {
        return false;
    }
}

describe('Player transport parity vs alphaTab AlphaSynthBase', () => {
    it('[PAR-102] natural end fires finished, then stateChanged(Paused, stopped=true)', () => {
        // alphaTab AlphaSynth.ts:565-566: finished.trigger() followed by stop(), and stop() emits
        // PlayerStateChangedEventArgs(Paused, stopped=true) (AlphaSynth.ts:381-384).
        const rig = GapHelpers.setup(4410);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        GapHelpers.drive(rig, 50, 0, () => rig.output.ofType('alphasynth.finished').length > 0);

        const msgs = rig.output.messages;
        const finishedIdx = msgs.findIndex((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.finished');
        expect(finishedIdx).toBeGreaterThanOrEqual(0);
        const statesAfter = msgs
            .slice(finishedIdx)
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged');
        expect(statesAfter.length).toBeGreaterThan(0);
        const last = statesAfter[statesAfter.length - 1];
        if (last.cmd === 'alphasynth.stateChanged') {
            expect(last.isPlaying).toBe(false);
            expect(last.stopped).toBe(true);
        }
    });

    it('[PAR-103] stop() rewinds to the playback range start', () => {
        // alphaTab AlphaSynth.ts:381: tickPosition = mainPlaybackRange ? mainPlaybackRange.startTick : 0.
        const rig = GapHelpers.setup(441000);
        rig.handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 44100, endTick: 220500 });
        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 44100 });
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        GapHelpers.drive(rig, 10, 0, GapHelpers.never);
        rig.handler.handleMessage({ cmd: 'alphasynth.stop' });

        expect(GapHelpers.lastPositionTick(rig)).toBe(44100);
    });

    it('[PAR-103] natural end of a playback range (no loop) rewinds to the range start', () => {
        // alphaTab AlphaSynth.ts:565-566 calls stop() at the end, which applies the range start (AlphaSynth.ts:381).
        const rig = GapHelpers.setup(441000);
        rig.handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 44100, endTick: 66150 });
        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 44100 });
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        GapHelpers.drive(rig, 100, 0, () => rig.output.ofType('alphasynth.finished').length > 0);

        expect(rig.output.ofType('alphasynth.finished').length).toBeGreaterThan(0);
        expect(GapHelpers.lastPositionTick(rig)).toBe(44100);
    });

    it('[PAR-104] setting a playback range seeks to its start tick', () => {
        // alphaTab AlphaSynth.ts:184-192: playbackRange setter assigns tickPosition = value.startTick
        // (a seek) and triggers playbackRangeChanged.
        const rig = GapHelpers.setup(441000);
        rig.handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 44100, endTick: 220500 });

        const seeks = rig.output
            .ofType('alphasynth.positionUpdate')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && m.isSeek);
        expect(seeks.length).toBeGreaterThan(0);
        expect(GapHelpers.lastPositionTick(rig)).toBe(44100);
    });

    it('[PAR-105] play() with count-in after a pause resumes the song at the paused position', () => {
        // alphaTab AlphaSynth.ts:324-329 + MidiFileSequencer.startCountIn (MidiFileSequencer.ts:695-701):
        // the count-in runs on a separate state; when it ends, AlphaSynth.ts:541-542 restores
        // timePosition = sequencer.currentTime of the main state, i.e. the paused position.
        const rig = GapHelpers.setup(441000);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        let consumed = GapHelpers.drive(rig, 30, 0, GapHelpers.never);
        rig.handler.handleMessage({ cmd: 'alphasynth.pause' });
        consumed = GapHelpers.drive(rig, 20, consumed, GapHelpers.never);
        const pausedTick = GapHelpers.lastPositionTick(rig);
        expect(pausedTick).toBeGreaterThan(44100);

        rig.handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 0.8 });
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        const beforeResume = rig.output.messages.length;
        GapHelpers.drive(rig, 120, 0, () => {
            const after = rig.output.messages.slice(beforeResume);
            const cif = after.findIndex((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.countInFinished');
            return (
                cif >= 0 &&
                after
                    .slice(cif)
                    .some((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && !m.isSeek)
            );
        });
        const after = rig.output.messages.slice(beforeResume);
        const cif = after.findIndex((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.countInFinished');
        expect(cif).toBeGreaterThanOrEqual(0);
        const firstSongPos = after
            .slice(cif)
            .find((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && !m.isSeek);
        expect(firstSongPos).toBeDefined();
        if (firstSongPos !== undefined && firstSongPos.cmd === 'alphasynth.positionUpdate') {
            expect(firstSongPos.currentTick).toBeGreaterThanOrEqual(pausedTick - 128);
        }
    });

    it('[PAR-119] play() without a loaded MIDI is a no-op', () => {
        // alphaTab AlphaSynth.ts:316-319: play() returns false and changes nothing when no MIDI is loaded.
        const handler = new SynthWorkerHandler();
        const output = new GapMockOutput();
        const sink = ScriptedAudioSink.forMilliseconds(1000, GapHelpers.sampleRate);
        handler.init(sink, GapHelpers.sampleRate, output);
        sink.attach(handler, output);
        output.messages.splice(0, output.messages.length);

        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.drain();

        const playing = output
            .ofType('alphasynth.stateChanged')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged' && m.isPlaying);
        expect(playing.length).toBe(0);
    });

    it('[PAR-104] seeks are clamped into the playback range', () => {
        // alphaTab MidiFileSequencer.mainSeek clamps to playbackRangeStartTime/EndTime.
        const rig = GapHelpers.setup(441000);
        rig.handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 44100, endTick: 220500 });
        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 1000 });
        expect(GapHelpers.lastPositionTick(rig)).toBe(44100);
        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 300000 });
        expect(GapHelpers.lastPositionTick(rig)).toBe(220500);
        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 100000 });
        expect(GapHelpers.lastPositionTick(rig)).toBe(100000);
    });

    it('[PAR-104] playbackRangeChanged follows the range seek; clearing the range reports null', () => {
        const rig = GapHelpers.setup(441000);
        rig.handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 44100, endTick: 220500 });
        const msgs = rig.output.messages;
        const seekIdx = msgs.findIndex((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate');
        const rangeIdx = msgs.findIndex((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.playbackRangeChanged');
        expect(seekIdx).toBeGreaterThanOrEqual(0);
        expect(rangeIdx).toBeGreaterThan(seekIdx);

        const player = new SynthPlayer();
        const out = new GapSentOutput();
        player.connect(out);
        const ranges: Array<PlaybackRangeChangedEventArgs> = [];
        player.playbackRangeChanged.on((e: PlaybackRangeChangedEventArgs) => ranges.push(e));
        out.receive(msgs[rangeIdx]);
        out.receive({ cmd: 'alphasynth.playbackRangeChanged', startTick: 0, endTick: 0 });
        expect(ranges.length).toBe(2);
        expect(ranges[0].playbackRange?.startTick).toBe(44100);
        expect(ranges[0].playbackRange?.endTick).toBe(220500);
        expect(ranges[1].playbackRange).toBeNull();
        expect(player.playbackRange).toBeNull();
    });

    it('[PAR-105] pause during the count-in keeps the position the count-in leads into', () => {
        const rig = GapHelpers.setup(441000);
        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 88200 });
        rig.handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 0.8 });
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        GapHelpers.drive(rig, 10, 0, GapHelpers.never);
        rig.handler.handleMessage({ cmd: 'alphasynth.pause' });
        GapHelpers.drive(rig, 10, 0, GapHelpers.never);
        expect(GapHelpers.lastPositionTick(rig)).toBe(88200);

        const before = rig.output.messages.length;
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        GapHelpers.drive(rig, 120, 0, () => rig.output.ofType('alphasynth.countInFinished').length > 0);
        GapHelpers.drive(rig, 10, 0, GapHelpers.never);
        const songTicks = rig.output.messages
            .slice(before)
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && !m.isSeek);
        expect(songTicks.length).toBeGreaterThan(0);
        const first = songTicks[0];
        if (first.cmd === 'alphasynth.positionUpdate') {
            expect(first.currentTick).toBeGreaterThanOrEqual(88200);
            expect(first.currentTick).toBeLessThan(88200 + 44100);
        }
    });

    it('[PAR-108] a seek during a preview moves the main position the preview returns to', () => {
        const rig = GapHelpers.setup(441000);
        const preview: Array<MidiEvent> = [{ ticks: 0, type: 'noteOn', channel: 0, key: 64, velocity: 100 }];
        rig.handler.handleMessage({
            cmd: 'alphasynth.playOneTime',
            events: preview,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 4410
        });
        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 132300 });
        GapHelpers.drive(rig, 40, 0, () => rig.output.ofType('alphasynth.oneTimeFinished').length > 0);
        expect(rig.output.ofType('alphasynth.oneTimeFinished').length).toBe(1);
        expect(GapHelpers.lastPositionTick(rig)).toBe(132300);
    });

    it('[PAR-119] play() while playing is ignored: no flush, no second stateChanged', () => {
        const rig = GapHelpers.setup(441000);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        GapHelpers.drive(rig, 5, 0, GapHelpers.never);
        const flushes = rig.reader.flushFades.length;
        const states = rig.output.ofType('alphasynth.stateChanged').length;
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        expect(rig.reader.flushFades.length).toBe(flushes);
        expect(rig.output.ofType('alphasynth.stateChanged').length).toBe(states);
    });

    it('[PAR-119] SynthPlayer.play() predicts the worker guard and leaves the decision to the worker', () => {
        const player = new SynthPlayer();
        const out = new GapSentOutput();
        player.connect(out);
        expect(player.play()).toBe(false);
        player.loadMidi([], [{ ticks: 0, microsecondsPerBeat: 500000 }], [], 480, 0);
        // `loadMidi(); play();` back to back: the worker handles them in order.
        expect(player.play()).toBe(true);
        out.receive({ cmd: 'alphasynth.midiLoaded', endTick: 0, endTime: 0, originalTempo: 120, modifiedTempo: 120 });
        expect(player.play()).toBe(true);
        out.receive({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        expect(player.play()).toBe(false);
        expect(out.sent.filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.play').length).toBe(4);
    });

    it('[BUG-103] commands after destroy() are not queued', () => {
        const player = new SynthPlayer();
        player.destroy();
        player.play();
        const out = new GapSentOutput();
        player.connect(out);
        expect(out.sent.length).toBe(0);
    });
});
