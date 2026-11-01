import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * Replays of alphaTab 2025-26 synth/player fixes (alphaTab2 origin/develop) against alphasynth2.
 * Each test asserts the alphaTab behaviour.
 */

/**
 * A worker message with the frames consumed when it was sent.
 *
 * @internal
 */
class E2Stamped {
    readonly at: number;
    readonly m: AlphaSynthWorkerMessage;
    constructor(at: number, m: AlphaSynthWorkerMessage) {
        this.at = at;
        this.m = m;
    }
}

/**
 * @record
 *
 * @internal
 */
interface E2Handles {
    handler: SynthWorkerHandler;
    reader: ScriptedAudioSink;
}

/** @internal */
class E2Output implements SynthWorkerOutput {
    messages: Array<E2Stamped> = [];
    consumed: number = 0;
    private _pending: Array<() => void> = [];
    sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.messages.push(new E2Stamped(this.consumed, msg));
    }
    scheduleMicrotask(callback: () => void): void {
        this._pending.push(callback);
    }
    scheduleTimeout(callback: () => void): void {
        this._pending.push(callback);
    }
    drain(): void {
        while (this._pending.length > 0) {
            this._pending.shift()!();
        }
    }
}

/** @internal */
class E2Sent implements ISynthOutput {
    readonly sampleRate: number = 44100;
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    sent: Array<AlphaSynthWorkerMessage> = [];
    sendMessage(msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        this.sent.push(msg);
    }
    activate(): void {}
}

/** @internal */
class E2Rig {
    static readonly sr: number = 44100;
    /** 120 BPM, 4/4, 44100 ticks per beat: one beat = 22050 frames = 44100 ticks. */
    static setup(output: E2Output): E2Handles {
        const handler = new SynthWorkerHandler();
        const reader = ScriptedAudioSink.forMilliseconds(1000, E2Rig.sr);
        handler.init(reader, E2Rig.sr, output);
        reader.attach(handler, output);
        const events: Array<MidiEvent> = [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }];
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 500000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 44100 * 8
        });
        return { handler: handler, reader: reader };
    }

    static run(output: E2Output, handler: SynthWorkerHandler, reader: ScriptedAudioSink, iterations: number): void {
        for (let i = 0; i < iterations; i++) {
            handler.requestRender();
            output.drain();
            const av = reader.availableForRead();
            if (av > 0) {
                const n = Math.min(av, 8820);
                output.consumed += n / 2;
                reader.read(new Float32Array(n), n);
            }
        }
    }

    /**
     * Frames consumed until the song itself starts at `startTick` (first post-count-in
     * position update, minus its progress since `startTick`; 2 ticks per frame).
     */
    static songStartFrame(output: E2Output, startTick: number): number {
        const cif = output.messages.findIndex((x: E2Stamped) => x.m.cmd === 'alphasynth.countInFinished');
        for (let i = cif; i >= 0 && i < output.messages.length; i++) {
            const m = output.messages[i].m;
            if (m.cmd === 'alphasynth.positionUpdate' && !m.isSeek) {
                return output.messages[i].at - (m.currentTick - startTick) / 2;
            }
        }
        return -1;
    }

    /** Tick of the first non-seek position update after the count-in ended. */
    static firstSongTick(output: E2Output): number {
        const cif = output.messages.findIndex((x: E2Stamped) => x.m.cmd === 'alphasynth.countInFinished');
        for (let i = cif; i >= 0 && i < output.messages.length; i++) {
            const m = output.messages[i].m;
            if (m.cmd === 'alphasynth.positionUpdate' && !m.isSeek) {
                return m.currentTick;
            }
        }
        return -1;
    }
}

describe('alphaTab synth fix replay (E2)', () => {
    it('[BUG-100] seek while stopped, then play with count-in, starts the song at the seek position', () => {
        // alphaTab MidiFileSequencer.startCountIn keeps the main state; AlphaSynth.ts restores
        // timePosition = sequencer.currentTime of the main state when the count-in ends.
        const output = new E2Output();
        const rig = E2Rig.setup(output);
        rig.handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 0.8 });
        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 88200 });
        output.messages.splice(0, output.messages.length);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        E2Rig.run(output, rig.handler, rig.reader, 60);

        expect(E2Rig.firstSongTick(output)).toBeGreaterThanOrEqual(88200 - 2000);
    });

    it('[BUG-101] count-in started mid-bar counts to the next bar beat (alphaTab SyncPoint.test mid-bar)', () => {
        // alphaTab c9015ccc0 test 'mid-bar': 4/4 @120 BPM, start on beat 3 (1000 ms): clicks at
        // 0 500 1000 1500 2000 2500 ms, count-in ends at 3000 ms = 132300 frames @44.1 kHz.
        const output = new E2Output();
        const rig = E2Rig.setup(output);
        rig.handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 0.8 });
        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 88200 });
        output.messages.splice(0, output.messages.length);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        E2Rig.run(output, rig.handler, rig.reader, 80);

        expect(E2Rig.songStartFrame(output, 88200)).toBeGreaterThan(130000);
        expect(E2Rig.songStartFrame(output, 88200)).toBeLessThan(134600);
    });

    it('[BUG-102] a zero-length tempo (0 us/beat) is sanitised so the sequence still has a finite duration', () => {
        // alphaTab d9e9aba9a: MidiFileSequencer._sanitizeBpm = max(bpm, 1) after endless loops on tiny BPMs.
        // 1 BPM = 60 s per beat; 4 beats at 44100 Hz = 240 s = 10584000 samples.
        const sequencer = new MidiSequencer();
        sequencer.load(
            {
                format: 0,
                ticksPerBeat: 480,
                tempoMap: [{ ticks: 0, microsecondsPerBeat: 0 }],
                timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
                events: [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }],
                durationTicks: 1920,
                portCount: 1
            },
            44100
        );
        expect(sequencer.durationSamples).toBe(10584000);
    });

    it('[BUG-103] messages sent before connect() are delivered once an output is connected', () => {
        // alphaTab d36a590ab buffers worklet messages issued before the worklet exists; the
        // alphaTab api issues loadSoundFont/loadMidi/play right after construction.
        const player = new SynthPlayer();
        player.play();
        const output = new E2Sent();
        player.connect(output);
        expect(output.sent.filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.play').length).toBe(1);
    });
});
