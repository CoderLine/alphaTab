import type { IOggVorbisDecodeJob } from '@coderline/alphasynth/core/audio/IOggVorbisDecodeJob';
import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import { VorbisDecodeJob } from '@coderline/alphasynth/core/audio/ogg/VorbisDecodeJob';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import type { SerializedDecodeRequest } from '@coderline/alphasynth/player/MidiEventType';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TransportAction } from '@coderline/alphasynth/player/TransportAction';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * Output that queues scheduled callbacks and remembers each distinct callback instance.
 *
 * @internal
 */
class SynthWorkerDecodeOutput implements SynthWorkerOutput {
    messages: Array<AlphaSynthWorkerMessage> = [];
    pending: Array<() => void> = [];
    distinctCallbacks: Array<() => void> = [];

    sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.messages.push(msg);
    }

    scheduleMicrotask(callback: () => void): void {
        this._track(callback);
    }

    scheduleTimeout(callback: () => void): void {
        this._track(callback);
    }

    private _track(callback: () => void): void {
        this.pending.push(callback);
        if (this.distinctCallbacks.indexOf(callback) < 0) {
            this.distinctCallbacks.push(callback);
        }
    }

    runOne(): void {
        const cb = this.pending.shift();
        if (cb !== undefined) {
            cb();
        }
    }

    drain(): void {
        let guard = 0;
        while (this.pending.length > 0 && guard < 100000) {
            this.runOne();
            guard++;
        }
    }

    count(cmd: string): number {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd).length;
    }
}

/**
 * Wraps a real decode job; accumulates the work units its steps spend and
 * samples how much audio the handler had rendered when a stream started.
 *
 * @internal
 */
class SynthWorkerDecodeCountingJob implements IOggVorbisDecodeJob {
    private readonly _inner: IOggVorbisDecodeJob;
    private readonly _owner: SynthWorkerDecodeCountingDecoder;

    constructor(inner: IOggVorbisDecodeJob, owner: SynthWorkerDecodeCountingDecoder) {
        this._inner = inner;
        this._owner = owner;
    }

    get isDone(): boolean {
        return this._inner.isDone;
    }

    get result(): Int16Array | null {
        return this._inner.result;
    }

    step(budget: number): number {
        const spent = this._inner.step(budget);
        this._owner.units += spent;
        if (this._inner.isDone) {
            this._owner.finished++;
        }
        return spent;
    }
}

/**
 * Real Vorbis decoder that counts started and finished streams and the work units spent.
 *
 * @internal
 */
class SynthWorkerDecodeCountingDecoder implements IOggVorbisDecoder {
    private readonly _inner: VorbisDecoder = new VorbisDecoder();
    /** Streams started. */
    calls: number = 0;
    finished: number = 0;
    units: number = 0;
    sink: ScriptedAudioSink | null = null;
    maxFramesHeldAtDecode: number = 0;

    decode(data: Uint8Array): Int16Array {
        return this._inner.decode(data);
    }

    beginDecode(data: Uint8Array): IOggVorbisDecodeJob {
        this.calls++;
        if (this.sink !== null && this.sink.heldFrames > this.maxFramesHeldAtDecode) {
            this.maxFramesHeldAtDecode = this.sink.heldFrames;
        }
        return new SynthWorkerDecodeCountingJob(this._inner.beginDecode(data), this);
    }
}

/** @internal */
class SynthWorkerDecodeHelpers {
    static readonly sampleRate: number = 44100;

    static sf3(): ArrayBuffer {
        return TestData.loadArrayBuffer('test-data/core/FluidR3Mono_GM.sf3');
    }

    static init(handler: SynthWorkerHandler, output: SynthWorkerDecodeOutput, sink: ScriptedAudioSink): void {
        handler.init(sink, SynthWorkerDecodeHelpers.sampleRate, output);
        output.messages.splice(0, output.messages.length);
    }

    static loadSimpleMidi(handler: SynthWorkerHandler): void {
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 441000
        });
    }
}

describe('SynthWorkerHandler — Vorbis decoder injection', () => {
    it('rejects an SF3 bank when no decoder is injected', () => {
        const output = new SynthWorkerDecodeOutput();
        const handler = new SynthWorkerHandler();
        SynthWorkerDecodeHelpers.init(handler, output, ScriptedAudioSink.forMilliseconds(500, 44100));

        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: SynthWorkerDecodeHelpers.sf3() });

        expect(output.count('alphasynth.bankLoaded')).toBe(0);
        const failed = output.messages.filter(
            (m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.soundFontLoadFailed'
        );
        expect(failed.length).toBe(1);
        const first = failed[0];
        if (first.cmd === 'alphasynth.soundFontLoadFailed') {
            expect(first.message).toContain('decoder');
        }
    });

    it('loads an SF2 bank without a decoder and ignores decode requests', () => {
        const output = new SynthWorkerDecodeOutput();
        const handler = new SynthWorkerHandler();
        SynthWorkerDecodeHelpers.init(handler, output, ScriptedAudioSink.forMilliseconds(500, 44100));

        handler.handleMessage({
            cmd: 'alphasynth.loadBank',
            buffer: TestData.loadArrayBuffer('test-data/core/sf_spec_test.sf2')
        });
        handler.handleMessage({
            cmd: 'alphasynth.decodeSamples',
            requests: [{ midiBank: 0, midiProgram: 0, keys: null, velocities: null }]
        });

        expect(output.count('alphasynth.bankLoaded')).toBe(1);
        expect(output.count('alphasynth.soundFontLoadFailed')).toBe(0);
        expect(handler.pendingDecodeRequests).toBe(0);
    });

    it('uses the injected decoder for SF3 banks', () => {
        const output = new SynthWorkerDecodeOutput();
        const decoder = new SynthWorkerDecodeCountingDecoder();
        const handler = new SynthWorkerHandler(decoder);
        SynthWorkerDecodeHelpers.init(handler, output, ScriptedAudioSink.forMilliseconds(500, 44100));

        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: SynthWorkerDecodeHelpers.sf3() });
        handler.handleMessage({
            cmd: 'alphasynth.decodeSamples',
            requests: [{ midiBank: 0, midiProgram: 0, keys: null, velocities: null }]
        });
        output.drain();

        expect(output.count('alphasynth.bankLoaded')).toBe(1);
        expect(decoder.calls).toBeGreaterThan(0);
        expect(handler.pendingDecodeRequests).toBe(0);
    });
});

describe('SynthWorkerHandler — incremental SF3 decode', () => {
    it('spends a bounded number of work units per event-loop slice, in request order', () => {
        const output = new SynthWorkerDecodeOutput();
        const decoder = new SynthWorkerDecodeCountingDecoder();
        const handler = new SynthWorkerHandler(decoder);
        SynthWorkerDecodeHelpers.init(handler, output, ScriptedAudioSink.forMilliseconds(500, 44100));
        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: SynthWorkerDecodeHelpers.sf3() });

        handler.handleMessage({
            cmd: 'alphasynth.decodeSamples',
            requests: [
                { midiBank: 0, midiProgram: 0, keys: null, velocities: null },
                { midiBank: 0, midiProgram: 40, keys: null, velocities: null }
            ]
        });

        handler.decodePacketsPerSlice = 20;

        // The message returns before any stream is decoded; the metronome preset joins the two requests.
        expect(decoder.calls).toBe(0);
        expect(handler.pendingDecodeRequests).toBe(3);

        let slices = 0;
        let lastPending = handler.pendingDecodeRequests;
        let metronomeDoneAfter = -1;
        while (output.pending.length > 0 && slices < 5000) {
            const before = decoder.units;
            output.runOne();
            slices++;
            expect(decoder.units - before).toBeLessThanOrEqual(20 + VorbisDecodeJob.SetupCost);
            expect(decoder.calls - decoder.finished).toBeLessThanOrEqual(1);
            const pending = handler.pendingDecodeRequests;
            expect(pending).toBeLessThanOrEqual(lastPending);
            if (pending === 2 && metronomeDoneAfter < 0) {
                metronomeDoneAfter = decoder.finished;
            }
            lastPending = pending;
        }

        expect(handler.pendingDecodeRequests).toBe(0);
        expect(decoder.calls).toBeGreaterThan(3);
        expect(decoder.finished).toBe(decoder.calls);
        // Streams span several slices.
        expect(slices).toBeGreaterThan(decoder.calls);
        expect(metronomeDoneAfter).toBeGreaterThan(0);
        expect(metronomeDoneAfter).toBeLessThan(decoder.calls);
    });

    it('drains requests with nothing to decode within one slice (SF2 bank)', () => {
        const output = new SynthWorkerDecodeOutput();
        const decoder = new SynthWorkerDecodeCountingDecoder();
        const handler = new SynthWorkerHandler(decoder);
        SynthWorkerDecodeHelpers.init(handler, output, ScriptedAudioSink.forMilliseconds(500, 44100));
        handler.handleMessage({
            cmd: 'alphasynth.loadBank',
            buffer: TestData.loadArrayBuffer('test-data/core/sf_spec_test.sf2')
        });
        output.drain();

        const requests: Array<SerializedDecodeRequest> = [];
        for (let program = 0; program < 10; program++) {
            requests.push({ midiBank: 0, midiProgram: program, keys: null, velocities: null });
        }
        handler.handleMessage({ cmd: 'alphasynth.decodeSamples', requests: requests });
        expect(handler.pendingDecodeRequests).toBe(11);

        output.runOne();
        expect(handler.pendingDecodeRequests).toBe(0);
        expect(output.pending.length).toBe(0);
        expect(decoder.calls).toBe(0);
    });

    it('drains already decoded SF3 requests within one slice', () => {
        const output = new SynthWorkerDecodeOutput();
        const decoder = new SynthWorkerDecodeCountingDecoder();
        const handler = new SynthWorkerHandler(decoder);
        SynthWorkerDecodeHelpers.init(handler, output, ScriptedAudioSink.forMilliseconds(500, 44100));
        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: SynthWorkerDecodeHelpers.sf3() });
        handler.handleMessage({
            cmd: 'alphasynth.decodeSamples',
            requests: [
                { midiBank: 0, midiProgram: 0, keys: null, velocities: null },
                { midiBank: 0, midiProgram: 40, keys: null, velocities: null }
            ]
        });
        output.drain();
        expect(handler.pendingDecodeRequests).toBe(0);
        const units = decoder.units;

        handler.handleMessage({
            cmd: 'alphasynth.decodeSamples',
            requests: [
                { midiBank: 0, midiProgram: 0, keys: null, velocities: null },
                { midiBank: 0, midiProgram: 40, keys: null, velocities: null },
                { midiBank: 0, midiProgram: 0, keys: null, velocities: null },
                { midiBank: 0, midiProgram: 40, keys: null, velocities: null }
            ]
        });
        expect(handler.pendingDecodeRequests).toBe(5);

        output.runOne();
        expect(handler.pendingDecodeRequests).toBe(0);
        expect(output.pending.length).toBe(0);
        expect(decoder.units).toBe(units);
    });

    it('spends the full packet budget in every slice but the last, across request boundaries', () => {
        const output = new SynthWorkerDecodeOutput();
        const decoder = new SynthWorkerDecodeCountingDecoder();
        const handler = new SynthWorkerHandler(decoder);
        SynthWorkerDecodeHelpers.init(handler, output, ScriptedAudioSink.forMilliseconds(500, 44100));
        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: SynthWorkerDecodeHelpers.sf3() });
        handler.decodePacketsPerSlice = 20;

        // Metronome, then real work interleaved with duplicates that have nothing left to decode.
        handler.handleMessage({
            cmd: 'alphasynth.decodeSamples',
            requests: [
                { midiBank: 0, midiProgram: 40, keys: null, velocities: null },
                { midiBank: 0, midiProgram: 40, keys: null, velocities: null },
                { midiBank: 0, midiProgram: 0, keys: null, velocities: null },
                { midiBank: 0, midiProgram: 40, keys: null, velocities: null },
                { midiBank: 0, midiProgram: 0, keys: null, velocities: null }
            ]
        });

        const spent: Array<number> = [];
        while (output.pending.length > 0 && spent.length < 5000) {
            const before = decoder.units;
            output.runOne();
            spent.push(decoder.units - before);
        }

        expect(handler.pendingDecodeRequests).toBe(0);
        expect(spent.length).toBeGreaterThan(3);
        for (let i = 0; i < spent.length; i++) {
            expect(spent[i]).toBeLessThanOrEqual(20 + VorbisDecodeJob.SetupCost);
            if (i < spent.length - 1) {
                expect(spent[i]).toBeGreaterThanOrEqual(20);
            }
        }
    });

    it('holds playback until pending decoding finishes, then renders', () => {
        const output = new SynthWorkerDecodeOutput();
        const decoder = new SynthWorkerDecodeCountingDecoder();
        const sink = ScriptedAudioSink.forMilliseconds(500, 44100);
        decoder.sink = sink;
        const handler = new SynthWorkerHandler(decoder);
        SynthWorkerDecodeHelpers.init(handler, output, sink);
        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: SynthWorkerDecodeHelpers.sf3() });
        SynthWorkerDecodeHelpers.loadSimpleMidi(handler);
        handler.handleMessage({
            cmd: 'alphasynth.decodeSamples',
            requests: [{ midiBank: 0, midiProgram: 0, keys: null, velocities: null }]
        });

        handler.handleMessage({ cmd: 'alphasynth.transport', action: TransportAction.Play, tick: 0, generation: 1 });
        handler.requestRender();
        output.drain();

        expect(decoder.calls).toBeGreaterThan(0);
        expect(decoder.maxFramesHeldAtDecode).toBe(0);
        expect(sink.heldFrames).toBeGreaterThan(0);
    });
});

describe('SynthWorkerHandler — render scheduling allocation', () => {
    it('reuses one callback instance for every render request', () => {
        const output = new SynthWorkerDecodeOutput();
        const sink = ScriptedAudioSink.forMilliseconds(500, 44100);
        const handler = new SynthWorkerHandler();
        SynthWorkerDecodeHelpers.init(handler, output, sink);
        handler.handleMessage({
            cmd: 'alphasynth.loadBank',
            buffer: TestData.loadArrayBuffer('test-data/core/sf_spec_test.sf2')
        });
        SynthWorkerDecodeHelpers.loadSimpleMidi(handler);
        handler.handleMessage({ cmd: 'alphasynth.transport', action: TransportAction.Play, tick: 0, generation: 1 });

        for (let i = 0; i < 20; i++) {
            handler.requestRender();
            output.drain();
            const buf = new Float32Array(sink.availableForRead());
            sink.read(buf, buf.length);
        }

        expect(output.distinctCallbacks.length).toBe(1);
    });
});
