import { type ILogger, Logger } from '@coderline/alphasynth/player/Logger';
import { MidiEventTypeCode, MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import type { OneShotOptions } from '@coderline/alphasynth/player/OneShotOptions';
import { OneShotRenderer } from '@coderline/alphasynth/player/OneShotRenderer';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { AuditRender } from 'test/test-helpers/AuditRender';
import { HostedHandlerOutput } from 'test/test-helpers/HostedHandlerOutput';
import { OneShotTestData } from 'test/test-helpers/OneShotTestData';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * A {@link SynthWorkerHandler} on a {@link ScriptedAudioSink} with a scripted
 * clock: microtasks (render bursts, reports) and timeouts (decode and one-shot
 * slices) are kept apart, so a test decides how many slices run per audio quantum.
 *
 * @internal
 */
class OneShotHarness implements SynthWorkerOutput {
    readonly handler: SynthWorkerHandler = new SynthWorkerHandler();
    readonly sink: ScriptedAudioSink;
    readonly hosted: HostedHandlerOutput;
    /** Every frame played, interleaved stereo. */
    output: Float32Array = new Float32Array(0);
    private _outputFrames: number = 0;
    private readonly _microtasks: Array<() => void> = [];
    private readonly _timeouts: Array<() => void> = [];

    constructor(bufferMs: number) {
        this.sink = new ScriptedAudioSink(Math.floor(((bufferMs / 1000) * OneShotTestData.rate) / 128) * 128, 0, true);
        this.hosted = new HostedHandlerOutput(this.handler, OneShotTestData.rate);
        this.hosted.scheduler = this;
        this.handler.init(this.sink, OneShotTestData.rate, this.hosted);
        this.sink.attach(this.handler, this.hosted);
    }

    sendToMain(_msg: AlphaSynthWorkerMessage): void {}

    /** The host's messages towards the player, in order. */
    get messages(): Array<AlphaSynthWorkerMessage> {
        return this.hosted.messages;
    }

    scheduleMicrotask(callback: () => void): void {
        this._microtasks.push(callback);
    }

    scheduleTimeout(callback: () => void): void {
        this._timeouts.push(callback);
    }

    send(msg: AlphaSynthWorkerMessage): void {
        this.hosted.send(msg);
        this.runMicrotasks();
    }

    runMicrotasks(): void {
        let guard = 0;
        while (this._microtasks.length > 0 && guard < 10000) {
            this._microtasks.shift()!();
            guard++;
        }
    }

    /** Runs the oldest timeout and the microtasks it schedules; `false` when none was pending. */
    runTimeout(): boolean {
        if (this._timeouts.length === 0) {
            return false;
        }
        this._timeouts.shift()!();
        this.runMicrotasks();
        return true;
    }

    /** Runs every pending task, including those they schedule. */
    runAll(): void {
        this.runMicrotasks();
        let guard = 0;
        while (this.runTimeout() && guard < 10000) {
            guard++;
        }
    }

    /** Plays `frames` frames into {@link output} in steps of 512, running every pending task before each. */
    play(frames: number): void {
        let left = frames;
        while (left > 0) {
            const n = left < 512 ? left : 512;
            this.runAll();
            this._consume(n);
            left -= n;
        }
    }

    /** Plays `frames` frames after at most one pending timeout (an event-loop task) ran. */
    playQuantum(frames: number): void {
        this.runMicrotasks();
        this.runTimeout();
        this._consume(frames);
    }

    /** The messages towards the player with command `cmd`; `oneShotStarted` only the renderer sends. */
    count(cmd: string): number {
        const source = cmd === 'alphasynth.oneShotStarted' ? this.hosted.replies : this.messages;
        return source.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd).length;
    }

    loadSong(events: Array<MidiEvent>, durationTicks: number): void {
        this.send({
            cmd: 'alphasynth.loadMidi',
            events: events,
            tempoMap: OneShotTestData.tempo(),
            timeSigMap: OneShotTestData.timeSig(),
            ticksPerBeat: 44100,
            durationTicks: durationTicks
        });
    }

    playOneShot(events: Array<MidiEvent>, durationTicks: number, options: OneShotOptions): void {
        this.send({
            cmd: 'alphasynth.playOneShot',
            events: events,
            tempoMap: OneShotTestData.tempo(),
            timeSigMap: OneShotTestData.timeSig(),
            ticksPerBeat: 44100,
            durationTicks: durationTicks,
            portCount: 1,
            options: options
        });
    }

    /** Left channel of the frames `from..from+frames` of {@link output}. */
    left(from: number, frames: number): Float32Array {
        const result = new Float32Array(frames);
        for (let i = 0; i < frames; i++) {
            result[i] = this.output[(from + i) * 2];
        }
        return result;
    }

    /** The song messages, one line each. */
    songMessages(): Array<string> {
        const lines: Array<string> = [];
        for (const m of this.messages) {
            if (m.cmd === 'alphasynth.positionUpdate') {
                lines.push(`position ${m.currentTick} ${m.currentTime} ${m.endTick} ${m.isSeek}`);
            } else if (m.cmd === 'alphasynth.midiEventsPlayed') {
                lines.push(`played ${m.events.map((e: MidiEvent) => e.ticks).join(',')}`);
            } else if (m.cmd === 'alphasynth.stateChanged') {
                lines.push(`state ${m.isPlaying} ${m.stopped}`);
            } else if (m.cmd !== 'alphasynth.oneShotStarted') {
                lines.push(m.cmd);
            }
        }
        return lines;
    }

    private _consume(frames: number): void {
        const dest = new Float32Array(frames * 2);
        this.sink.consume(frames, dest);
        if ((this._outputFrames + frames) * 2 > this.output.length) {
            const grown = new Float32Array(Math.max(this.output.length * 2, (this._outputFrames + frames) * 2));
            grown.set(this.output.subarray(0, this._outputFrames * 2), 0);
            this.output = grown;
        }
        this.output.set(dest, this._outputFrames * 2);
        this._outputFrames += frames;
        this.runMicrotasks();
    }
}

/**
 * Collects the warnings logged while installed.
 *
 * @internal
 */
class OneShotWarningLog implements ILogger {
    readonly warnings: Array<string> = [];

    debug(_category: string, _msg: string): void {}
    info(_category: string, _msg: string): void {}
    warning(_category: string, msg: string): void {
        this.warnings.push(msg);
    }
    error(_category: string, _msg: string): void {}
}

/**
 * @internal
 */
class OneShotTestHelpers {
    static readonly step: number = 512;

    /** The song of the paired runs: a long note on channel 0 and three short ones on channel 2. */
    static song(): Array<MidiEvent> {
        return [
            { ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
            { ticks: 11025, type: 'noteOn', channel: 2, key: 64, velocity: 90 },
            { ticks: 22050, type: 'noteOff', channel: 2, key: 64 },
            { ticks: 33075, type: 'noteOn', channel: 2, key: 67, velocity: 90 },
            { ticks: 44100, type: 'noteOff', channel: 2, key: 67 },
            { ticks: 55125, type: 'noteOn', channel: 2, key: 72, velocity: 90 },
            { ticks: 66150, type: 'noteOff', channel: 2, key: 72 },
            { ticks: 88200, type: 'noteOff', channel: 0, key: 60 }
        ];
    }

    /**
     * Plays the song for `steps` steps of {@link step} frames. With `oneShot`, a
     * one-second one-shot is requested before step 20; `seekStep` and `pauseStep`
     * (-1 = none) add a seek to tick 30000 or a pause resumed 60 steps later.
     */
    static run(oneShot: boolean, seekStep: number, pauseStep: number, steps: number): OneShotHarness {
        const h = new OneShotHarness(300);
        h.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank() });
        h.send({
            cmd: 'alphasynth.setMidiEventsFilter',
            mask: MidiEventTypeCodes.buildFilter(new Int32Array([MidiEventTypeCode.NoteOn]))
        });
        h.loadSong(OneShotTestHelpers.song(), 88200);
        h.send({ cmd: 'alphasynth.play' });
        for (let i = 0; i < steps; i++) {
            if (oneShot && i === 20) {
                h.playOneShot(OneShotTestData.note(1, 72, 44100), 44100, OneShotTestData.options());
            }
            if (i === seekStep) {
                h.send({ cmd: 'alphasynth.seek', tick: 30000 });
            }
            if (i === pauseStep) {
                h.send({ cmd: 'alphasynth.pause' });
            }
            if (pauseStep >= 0 && i === pauseStep + 60) {
                h.send({ cmd: 'alphasynth.play' });
            }
            h.play(OneShotTestHelpers.step);
        }
        return h;
    }

    /** Asserts that the output of `b` is the output of `a` plus the one-shot of `b`, and returns its length. */
    static expectOneShotAdded(a: OneShotHarness, b: OneShotHarness): number {
        expect(b.sink.oneShots.length).toBe(1);
        const oneShot = b.sink.oneShots[0];
        const start = b.sink.oneShotStartFrames[0];
        const frames = oneShot.length / 2;
        expect(a.output.length).toBe(b.output.length);
        let maxDiff = 0;
        for (let i = 0; i < a.output.length; i++) {
            const frame = i >> 1;
            const expected = frame >= start && frame < start + frames ? oneShot[i - start * 2] : 0;
            const d = Math.abs(b.output[i] - a.output[i] - expected);
            if (d > maxDiff) {
                maxDiff = d;
            }
        }
        expect(maxDiff).toBeLessThan(1e-6);
        return frames;
    }

    static peak(samples: Float32Array, from: number, to: number): number {
        let peak = 0;
        for (let i = from; i < to; i++) {
            const a = Math.abs(samples[i]);
            if (a > peak) {
                peak = a;
            }
        }
        return peak;
    }

    static same(a: Float32Array, b: Float32Array): boolean {
        if (a.length !== b.length) {
            return false;
        }
        for (let i = 0; i < a.length; i++) {
            if (a[i] !== b[i]) {
                return false;
            }
        }
        return true;
    }

    /** Frequency of the left channel of an interleaved one-shot, after its first 2048 frames. */
    static hz(oneShot: Float32Array, frames: number): number {
        const left = new Float32Array(frames);
        for (let i = 0; i < frames; i++) {
            left[i] = oneShot[(2048 + i) * 2];
        }
        return AuditRender.zeroCrossingHz(left, OneShotTestData.rate);
    }
}

describe('one-shot core guarantee', () => {
    it('positions, played events and finished are the same with and without a one-shot', () => {
        const a = OneShotTestHelpers.run(false, -1, -1, 300);
        const b = OneShotTestHelpers.run(true, -1, -1, 300);
        expect(b.count('alphasynth.oneShotStarted')).toBe(1);
        expect(a.count('alphasynth.finished')).toBe(1);
        expect(b.songMessages()).toEqual(a.songMessages());
        const frames = OneShotTestHelpers.expectOneShotAdded(a, b);
        expect(frames).toBeGreaterThanOrEqual(44100);
    });

    it('a seek during the one-shot leaves it sounding and the song the same', () => {
        const a = OneShotTestHelpers.run(false, 40, -1, 300);
        const b = OneShotTestHelpers.run(true, 40, -1, 300);
        expect(b.songMessages()).toEqual(a.songMessages());
        const frames = OneShotTestHelpers.expectOneShotAdded(a, b);
        // The seek came 20 steps after the one-shot started, well before its end.
        expect(b.sink.oneShotStartFrames[0] + frames).toBeGreaterThan(40 * OneShotTestHelpers.step);
    });

    it('a pause during the one-shot leaves it sounding and the song the same', () => {
        const a = OneShotTestHelpers.run(false, -1, 40, 360);
        const b = OneShotTestHelpers.run(true, -1, 40, 360);
        expect(b.songMessages()).toEqual(a.songMessages());
        OneShotTestHelpers.expectOneShotAdded(a, b);
        // While paused the output is the one-shot alone.
        const pausedFrom = 60 * OneShotTestHelpers.step;
        expect(OneShotTestHelpers.peak(a.output, pausedFrom * 2, (pausedFrom + 4096) * 2)).toBe(0);
        expect(OneShotTestHelpers.peak(b.output, pausedFrom * 2, (pausedFrom + 4096) * 2)).toBeGreaterThan(0.01);
    });
});

describe('one-shot slices', () => {
    it('a 10 s one-shot never starves a 50 ms buffer and renders at most one slice per task', () => {
        // The web pool keeps half of a 50 ms buffer: 1024 frames at 44.1 kHz.
        const h = new OneShotHarness(25);
        h.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank() });
        h.loadSong(OneShotTestData.note(0, 60, 44100 * 30), 44100 * 30);
        h.send({ cmd: 'alphasynth.play' });
        for (let i = 0; i < 20; i++) {
            h.playQuantum(128);
        }
        const underrunBefore = h.sink.underrunFrames;
        // A note held beyond the sequence: the length limit cuts it.
        h.playOneShot(
            [{ ticks: 0, type: 'noteOn', channel: 1, key: 72, velocity: 100 }],
            44100 * 8,
            OneShotTestData.options()
        );
        let maxSlice = 0;
        let quanta = 0;
        while (h.count('alphasynth.oneShotStarted') === 0 && quanta < 2000) {
            const renderer = h.handler.oneShotRenderer!;
            const before = renderer.frames;
            h.playQuantum(128);
            const after = h.count('alphasynth.oneShotStarted') > 0 ? h.sink.oneShots[0].length / 2 : renderer.frames;
            if (after - before > maxSlice) {
                maxSlice = after - before;
            }
            quanta++;
        }
        expect(h.count('alphasynth.oneShotStarted')).toBe(1);
        expect(maxSlice).toBeLessThanOrEqual(SynthWorkerHandler.DefaultOneShotFramesPerSlice);
        expect(quanta).toBeGreaterThan(100);
        expect(h.sink.underrunFrames).toBe(underrunBefore);
        expect(h.sink.oneShots[0].length / 2).toBeLessThanOrEqual(OneShotRenderer.LengthLimitSeconds * 44100);
        expect(h.sink.oneShots[0].length / 2).toBeGreaterThan(OneShotRenderer.LengthLimitSeconds * 44100 - 128);
        // A cut at the limit fades out: the last frame is silent.
        const last = h.sink.oneShots[0].length - 2;
        expect(Math.abs(h.sink.oneShots[0][last])).toBeLessThan(1e-3);
    });

    it('a second request during a render replaces the first', () => {
        const reference = new OneShotHarness(300);
        reference.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank() });
        reference.playOneShot(OneShotTestData.note(0, 67, 4410), 4410, OneShotTestData.options());
        reference.runAll();

        const h = new OneShotHarness(300);
        h.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank() });
        h.playOneShot(OneShotTestData.note(0, 60, 44100 * 4), 44100 * 4, OneShotTestData.options());
        h.runTimeout();
        h.runTimeout();
        h.playOneShot(OneShotTestData.note(0, 67, 4410), 4410, OneShotTestData.options());
        h.runAll();
        expect(h.sink.oneShots.length).toBe(1);
        expect(h.count('alphasynth.oneShotStarted')).toBe(1);
        expect(OneShotTestHelpers.same(h.sink.oneShots[0], reference.sink.oneShots[0])).toBe(true);
    });

    it('removing a bank during a render cancels it', () => {
        const h = new OneShotHarness(300);
        h.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank() });
        h.playOneShot(OneShotTestData.note(0, 60, 44100 * 4), 44100 * 4, OneShotTestData.options());
        h.runTimeout();
        let bankId = -1;
        for (const m of h.messages) {
            if (m.cmd === 'alphasynth.bankInfo') {
                bankId = m.bankId;
            }
        }
        h.send({ cmd: 'alphasynth.removeBank', bankId: bankId });
        h.runAll();
        expect(h.sink.oneShots.length).toBe(0);
        expect(h.count('alphasynth.oneShotStarted')).toBe(0);
    });
});

describe('one-shot renderer kept between requests', () => {
    it('reuses the renderer and renders identical input identically', () => {
        const h = new OneShotHarness(300);
        h.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank() });
        const events: Array<MidiEvent> = [
            { ticks: 0, type: 'programChange', channel: 0, program: 1 },
            { ticks: 0, type: 'controlChange', channel: 0, cc: 7, value: 60 },
            { ticks: 0, type: 'noteOn', channel: 0, key: 64, velocity: 100 },
            { ticks: 8820, type: 'noteOff', channel: 0, key: 64 }
        ];
        h.playOneShot(events, 8820, OneShotTestData.options());
        h.runAll();
        const first = h.handler.oneShotRenderer;
        h.playOneShot(events, 8820, OneShotTestData.options());
        h.runAll();
        expect(h.handler.oneShotRenderer).toBe(first);
        expect(h.sink.oneShots.length).toBe(2);
        expect(OneShotTestHelpers.same(h.sink.oneShots[0], h.sink.oneShots[1])).toBe(true);
    });

    it('uses a sound font loaded after the first one-shot', () => {
        const h = new OneShotHarness(300);
        h.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank() });
        h.playOneShot(OneShotTestData.note(0, 60, 22050), 22050, OneShotTestData.options());
        h.runAll();
        // The newest bank wins the preset lookup and plays an octave higher.
        h.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank(2) });
        h.playOneShot(OneShotTestData.note(0, 60, 22050), 22050, OneShotTestData.options());
        h.runAll();
        expect(h.sink.oneShots.length).toBe(2);
        expect(OneShotTestHelpers.hz(h.sink.oneShots[0], 8192)).toBeCloseTo(OneShotTestData.lowHz, -1);
        expect(OneShotTestHelpers.hz(h.sink.oneShots[1], 8192)).toBeCloseTo(OneShotTestData.lowHz * 2, -1);
    });

    it('creates a new renderer after releaseOneShot', () => {
        const h = new OneShotHarness(300);
        h.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank() });
        h.playOneShot(OneShotTestData.note(0, 60, 4410), 4410, OneShotTestData.options());
        h.runAll();
        const first = h.handler.oneShotRenderer;
        expect(first).not.toBeNull();
        h.send({ cmd: 'alphasynth.releaseOneShot' });
        expect(h.handler.oneShotRenderer).toBeNull();
        h.playOneShot(OneShotTestData.note(0, 60, 4410), 4410, OneShotTestData.options());
        h.runAll();
        expect(h.handler.oneShotRenderer).not.toBeNull();
        expect(h.handler.oneShotRenderer === first).toBe(false);
        expect(h.sink.oneShots.length).toBe(2);
        expect(OneShotTestHelpers.same(h.sink.oneShots[0], h.sink.oneShots[1])).toBe(true);
    });
});

describe('one-shot handler', () => {
    it('without a sound font logs a warning and posts nothing', () => {
        const saved = Logger.log;
        const log = new OneShotWarningLog();
        Logger.log = log;
        try {
            const h = new OneShotHarness(300);
            h.playOneShot(OneShotTestData.note(0, 60, 4410), 4410, OneShotTestData.options());
            h.runAll();
            h.play(44100);
            expect(log.warnings.length).toBe(1);
            expect(h.sink.oneShots.length).toBe(0);
            expect(h.handler.oneShotRenderer).toBeNull();
            expect(h.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd !== 'alphasynth.ready').length).toBe(0);
        } finally {
            Logger.log = saved;
        }
    });

    it('lasts the note plus a tail that ends in silence, below the length limit', () => {
        const h = new OneShotHarness(300);
        h.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank() });
        h.playOneShot(OneShotTestData.note(0, 60, 22050), 22050, OneShotTestData.options());
        h.runAll();
        expect(h.sink.oneShots.length).toBe(1);
        const samples = h.sink.oneShots[0];
        const frames = samples.length / 2;
        expect(frames).toBeGreaterThanOrEqual(22050 + OneShotRenderer.SilenceFrames);
        expect(frames).toBeLessThan(22050 + OneShotRenderer.TailLimitSeconds * 44100);
        expect(OneShotTestHelpers.peak(samples, 0, 22050 * 2)).toBeGreaterThan(0.01);
        const tail = (frames - OneShotRenderer.SilenceFrames) * 2;
        expect(OneShotTestHelpers.peak(samples, tail, samples.length)).toBeLessThan(OneShotRenderer.SilenceThreshold);
        expect(h.sink.oneShotFades[0]).toBe(441);
    });

    it('starts a note less than 64 frames before its time', () => {
        const h = new OneShotHarness(300);
        h.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank() });
        h.playOneShot(
            [
                { ticks: 1023, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
                { ticks: 5000, type: 'noteOff', channel: 0, key: 60 }
            ],
            5000,
            OneShotTestData.options()
        );
        h.runAll();
        const samples = h.sink.oneShots[0];
        expect(OneShotTestHelpers.peak(samples, 0, (1023 - 64) * 2)).toBe(0);
        expect(OneShotTestHelpers.peak(samples, (1023 - 64) * 2, 1200 * 2)).toBeGreaterThan(0.01);
    });

    it('a program change in the one-shot leaves the program of the song channel alone', () => {
        const h = new OneShotHarness(300);
        h.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank() });
        const song: Array<MidiEvent> = [
            { ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
            { ticks: 22050, type: 'noteOff', channel: 0, key: 60 },
            { ticks: 33075, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
            { ticks: 88200, type: 'noteOff', channel: 0, key: 60 }
        ];
        h.loadSong(song, 88200);
        h.send({ cmd: 'alphasynth.play' });
        h.play(8192);
        h.playOneShot(
            [
                { ticks: 0, type: 'programChange', channel: 0, program: 1 },
                { ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
                { ticks: 4410, type: 'noteOff', channel: 0, key: 60 }
            ],
            4410,
            OneShotTestData.options()
        );
        h.play(8192);
        expect(OneShotTestHelpers.hz(h.sink.oneShots[0], 1024)).toBeCloseTo(OneShotTestData.highHz, -1);
        h.play(44100);
        // The song's second note starts after the one-shot ended, on the song's program 0.
        expect(AuditRender.zeroCrossingHz(h.left(40000, 16384), OneShotTestData.rate)).toBeCloseTo(
            OneShotTestData.lowHz,
            -1
        );
    });

    it('follows the transposition, channel volume and master volume of the options', () => {
        const h = new OneShotHarness(300);
        h.send({ cmd: 'alphasynth.loadBank', buffer: OneShotTestData.bank() });
        h.playOneShot(OneShotTestData.note(0, 60, 22050), 22050, OneShotTestData.options());
        const options = OneShotTestData.options();
        options.channelTranspositions.set(0, 12);
        h.runAll();
        h.playOneShot(OneShotTestData.note(0, 60, 22050), 22050, options);
        h.runAll();
        const quiet = OneShotTestData.options();
        quiet.channelVolumes.set(0, 0.5);
        quiet.masterVolume = 16383 / 2;
        h.playOneShot(OneShotTestData.note(0, 60, 22050), 22050, quiet);
        h.runAll();
        expect(OneShotTestHelpers.hz(h.sink.oneShots[1], 8192)).toBeCloseTo(OneShotTestData.lowHz * 2, -1);
        const full = OneShotTestHelpers.peak(h.sink.oneShots[0], 0, 22050 * 2);
        const reduced = OneShotTestHelpers.peak(h.sink.oneShots[2], 0, 22050 * 2);
        expect(reduced / full).toBeCloseTo(0.25, 2);
    });
});
