import type { MidiEvent, MidiFile } from '@coderline/alphasynth/player/MidiTypes';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { PositionUpdates } from 'test/test-helpers/PositionUpdates';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

// ─── Test helpers ────────────────────────────────────────────────────

/**
 * @record
 *
 * @internal
 */
interface HandlerRig {
    handler: SynthWorkerHandler;
    output: SynthWorkerHandlerMockOutput;
    reader: ScriptedAudioSink;
}

/**
 * Mock output that captures messages and lets tests drive the render loop
 * synchronously by executing scheduled callbacks on demand.
 *
 * @internal
 */
class SynthWorkerHandlerMockOutput implements SynthWorkerOutput {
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

    /** Execute all pending callbacks until none remain (max 500 iterations). */
    drain(): void {
        let iterations = 0;
        while (this._pending.length > 0 && iterations < 500) {
            const cb = this._pending.shift()!;
            cb();
            iterations++;
        }
    }

    /** Number of pending callbacks. */
    get pendingCount(): number {
        return this._pending.length;
    }

    /** Return all messages with a specific cmd. */
    ofType(cmd: string): Array<AlphaSynthWorkerMessage> {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd);
    }

    /** Clear captured messages. */
    clear(): void {
        this.messages.splice(0, this.messages.length);
    }
}

/**
 * Static helpers for the SynthWorkerHandler tests. Top-level functions/consts
 * are not transpilable to C#/Kotlin; statics on a class lower cleanly.
 *
 * @internal
 */
class SynthWorkerHandlerTestHelpers {
    static readonly sampleRate: number = 44100;

    /**
     * Creates a MidiFile with 1 tick = 1 sample mapping (ticksPerBeat=44100,
     * tempo=1_000_000 µs/beat at 44100 Hz).
     */
    static makeMidi(events: Array<MidiEvent>, durationTicks: number): MidiFile {
        return {
            format: 0,
            ticksPerBeat: 44100,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            events: events,
            durationTicks: durationTicks,
            portCount: 1
        };
    }

    /** Simple MIDI: one note at tick 0, 10 seconds long. */
    static makeSimpleMidi(): MidiFile {
        return SynthWorkerHandlerTestHelpers.makeMidi(
            [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }],
            441000
        );
    }

    /**
     * Drive the render + consumption loop until a condition is met. Consumes
     * audio in ~100 ms chunks to match real AudioWorklet behavior.
     */
    static driveUntil(
        handler: SynthWorkerHandler,
        output: SynthWorkerHandlerMockOutput,
        reader: ScriptedAudioSink,
        condition: () => boolean,
        maxIterations: number
    ): number {
        const chunkFrames = Math.round(SynthWorkerHandlerTestHelpers.sampleRate * 0.1);
        let totalConsumed = 0;
        for (let i = 0; i < maxIterations && !condition(); i++) {
            handler.requestRender();
            output.drain();

            const available = reader.availableForRead();
            if (available > 0) {
                const chunkFloats = Math.min(available, chunkFrames * 2);
                const buf = new Float32Array(chunkFloats);
                reader.read(buf, chunkFloats);
                totalConsumed += chunkFloats / 2;
            }
        }
        return totalConsumed;
    }
}

// ─── Tests ───────────────────────────────────────────────────────────

describe('SynthWorkerHandler — state change signals', () => {
    let handler: SynthWorkerHandler;
    let output: SynthWorkerHandlerMockOutput;

    function setupEach(): void {
        handler = new SynthWorkerHandler();
        output = new SynthWorkerHandlerMockOutput();
        const sink = ScriptedAudioSink.forMilliseconds(500, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(sink, SynthWorkerHandlerTestHelpers.sampleRate, output);
        sink.attach(handler, output);
        output.clear(); // discard 'ready' message

        // Load minimal MIDI so the sequencer is ready.
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: SynthWorkerHandlerTestHelpers.makeSimpleMidi().events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 441000
        });
        output.clear();
    }

    it('play sends stateChanged(true)', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.play' });

        const stateMessages = output.ofType('alphasynth.stateChanged');
        expect(stateMessages.length).toBe(1);
        const m0 = stateMessages[0];
        if (m0.cmd === 'alphasynth.stateChanged') {
            expect(m0.isPlaying).toBe(true);
        }
    });

    it('pause sends stateChanged(false)', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.pause' });

        const stateMessages = output.ofType('alphasynth.stateChanged');
        expect(stateMessages.length).toBe(1);
        const m0 = stateMessages[0];
        if (m0.cmd === 'alphasynth.stateChanged') {
            expect(m0.isPlaying).toBe(false);
        }
    });

    it('stop sends stateChanged(false)', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.stop' });

        const stateMessages = output.ofType('alphasynth.stateChanged');
        expect(stateMessages.length).toBe(1);
        const m0 = stateMessages[0];
        if (m0.cmd === 'alphasynth.stateChanged') {
            expect(m0.isPlaying).toBe(false);
        }
    });

    it('stop also sends positionUpdate with isSeek=true and tick=0', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.stop' });

        const posMessages = output.ofType('alphasynth.positionUpdate');
        expect(posMessages.length).toBe(1);
        const pos = posMessages[0];
        if (pos.cmd === 'alphasynth.positionUpdate') {
            expect(pos.currentTick).toBe(0);
            expect(pos.isSeek).toBe(true);
        }
    });
});

describe('SynthWorkerHandler — render loop idle guard', () => {
    let handler: SynthWorkerHandler;
    let output: SynthWorkerHandlerMockOutput;
    let reader: ScriptedAudioSink;

    function setupEach(): void {
        handler = new SynthWorkerHandler();
        output = new SynthWorkerHandlerMockOutput();
        // Use a large buffer so ramp can complete without needing consumption.
        reader = ScriptedAudioSink.forMilliseconds(1000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: SynthWorkerHandlerTestHelpers.makeSimpleMidi().events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 441000
        });
        output.clear();
    }

    it('render loop generates audio when playing', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.drain();

        expect(reader.availableForRead()).toBeGreaterThan(0);
    });

    it('render loop does not generate audio after stop', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.drain();

        // Stop and drain the ring buffer.
        handler.handleMessage({ cmd: 'alphasynth.stop' });
        const afterStop = reader.availableForRead();

        // Trigger a render request (simulating AudioWorklet needData).
        handler.requestRender();
        output.drain();

        // No new audio should have been written.
        expect(reader.availableForRead()).toBe(afterStop);
    });
});

describe('SynthWorkerHandler — position updates skip when paused', () => {
    let handler: SynthWorkerHandler;
    let output: SynthWorkerHandlerMockOutput;
    let reader: ScriptedAudioSink;

    function setupEach(): void {
        handler = new SynthWorkerHandler();
        output = new SynthWorkerHandlerMockOutput();
        reader = ScriptedAudioSink.forMilliseconds(1000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: SynthWorkerHandlerTestHelpers.makeSimpleMidi().events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 441000
        });
        output.clear();
    }

    it('onSamplesPlayed sends positionUpdate while playing', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.drain();
        output.clear();

        handler.onSamplesPlayed(reader.epoch, 4410);

        const posMessages = output.ofType('alphasynth.positionUpdate');
        expect(posMessages.length).toBe(1);
    });

    it('onSamplesPlayed does not send positionUpdate after pause ramp', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.drain();

        // Consume some data to make room for the pause ramp (~28 blocks).
        const available = reader.availableForRead();
        if (available > 0) {
            const buf = new Float32Array(available);
            reader.read(buf, available);
        }

        // Pause and complete the ramp.
        handler.handleMessage({ cmd: 'alphasynth.pause' });
        output.drain();
        output.clear();

        // Simulate AudioWorklet reporting frames after pause.
        handler.onSamplesPlayed(reader.epoch, 1000);

        const posMessages = output.ofType('alphasynth.positionUpdate');
        expect(posMessages.length).toBe(0);
    });
});

describe('SynthWorkerHandler — pause seeks to output position', () => {
    it('resumes from the output position, not the generation position', () => {
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(1000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: SynthWorkerHandlerTestHelpers.makeSimpleMidi().events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 441000
        });
        output.clear();

        // Play and let the render loop fill the ring buffer (generation ahead of output).
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.drain();

        // The ring buffer should have audio — generation is ahead of output.
        const generatedFloats = reader.availableForRead();
        expect(generatedFloats).toBeGreaterThan(0);
        const generatedFrames = generatedFloats / 2;

        // Simulate the AudioWorklet having consumed only a portion of the buffer.
        const consumedFrames = Math.floor(generatedFrames / 3);
        const consumeBuf = new Float32Array(consumedFrames * 2);
        reader.read(consumeBuf, consumedFrames * 2);

        // Pause — ramp completes in render loop.
        handler.handleMessage({ cmd: 'alphasynth.pause' });
        output.drain();

        // Find the final positionUpdate sent after pause ramp.
        const posMessages = output.ofType('alphasynth.positionUpdate');
        expect(posMessages.length).toBeGreaterThan(0);
        const lastPos = posMessages[posMessages.length - 1];
        if (lastPos.cmd === 'alphasynth.positionUpdate') {
            // With 1:1 tick→sample mapping, the tick should match the consumed frames,
            // not the full generated frames. Allow a small tolerance for ramp overshoot.
            expect(lastPos.currentTick).toBeGreaterThanOrEqual(consumedFrames - 128);
            expect(lastPos.currentTick).toBeLessThan(generatedFrames);
            expect(lastPos.isSeek).toBe(true);
        }
    });
});

describe('SynthWorkerHandler — playback finish sends stateChanged', () => {
    it('sends stateChanged(false) when playback ends naturally', () => {
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(1000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);

        // Very short MIDI: 128 ticks = 129 samples at 1:1 mapping.
        // The render loop will detect end, ramp down, then signal finish.
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 128
        });
        output.clear();

        // Step 1: Play and drain — render loop detects end, ramps down,
        // then stops generating (generationFinished = true).
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.drain();

        // Step 2: Simulate output consuming all generated audio.
        const availableFloats = reader.availableForRead();
        if (availableFloats > 0) {
            const buf = new Float32Array(availableFloats);
            reader.read(buf, availableFloats);
        }

        const stateMessages = output.ofType('alphasynth.stateChanged');
        const lastState = stateMessages[stateMessages.length - 1];
        if (lastState.cmd === 'alphasynth.stateChanged') {
            expect(lastState.isPlaying).toBe(false);
        }

        const finishedMessages = output.ofType('alphasynth.finished');
        expect(finishedMessages.length).toBeGreaterThan(0);
    });
});

describe('SynthWorkerHandler — count-in with 4/4 MIDI', () => {
    // 4 quarter notes at 120 BPM (480 PPQ): each beat = 480 ticks = 22050 samples.
    // Total duration = 4 beats = 1920 ticks.
    const TicksPerBeat = 480;
    const Tempo = 500_000; // 120 BPM
    const DurationTicks = TicksPerBeat * 4;

    function make4QuarterMidi(): MidiFile {
        return {
            format: 0,
            ticksPerBeat: TicksPerBeat,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: Tempo }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            events: [
                { ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
                { ticks: TicksPerBeat, type: 'noteOn', channel: 0, key: 62, velocity: 100 },
                { ticks: TicksPerBeat * 2, type: 'noteOn', channel: 0, key: 64, velocity: 100 },
                { ticks: TicksPerBeat * 3, type: 'noteOn', channel: 0, key: 65, velocity: 100 }
            ],
            durationTicks: DurationTicks,
            portCount: 1
        };
    }

    function setupWithCountIn(): HandlerRig {
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(3000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        const midi = make4QuarterMidi();
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });

        // Enable count-in (1 bar).
        handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 0.8 });
        // Enable metronome so we can verify it works after count-in.
        handler.handleMessage({ cmd: 'alphasynth.setMetronome', volume: 0.8 });
        output.clear();

        return { handler, output, reader };
    }

    /** ~100ms consumption chunk, matching real AudioWorklet report interval. */
    const ConsumeChunkFrames = Math.round(SynthWorkerHandlerTestHelpers.sampleRate * 0.1);

    /**
     * Simulate the full render + output-consumption loop until a condition is met
     * or a maximum number of iterations is reached. Consumes audio in ~100ms
     * chunks to match real AudioWorklet behavior.
     */
    function runUntil(
        handler: SynthWorkerHandler,
        output: SynthWorkerHandlerMockOutput,
        reader: ScriptedAudioSink,
        condition: () => boolean,
        maxIterations: number
    ): number {
        let totalConsumed = 0;
        for (let i = 0; i < maxIterations && !condition(); i++) {
            // Generate audio.
            handler.requestRender();
            output.drain();

            // Consume in ~100ms chunks (like the real AudioWorklet).
            const available = reader.availableForRead();
            if (available > 0) {
                const chunkFloats = Math.min(available, ConsumeChunkFrames * 2);
                const buf = new Float32Array(chunkFloats);
                reader.read(buf, chunkFloats);
                totalConsumed += chunkFloats / 2;
            }
        }
        return totalConsumed;
    }

    it('count-in produces countInFinished and sequencer starts playing', () => {
        const result1 = setupWithCountIn();
        const handler = result1.handler;
        const output = result1.output;
        const reader = result1.reader;

        handler.handleMessage({ cmd: 'alphasynth.play' });

        // Run until countInFinished is received.
        runUntil(handler, output, reader, () => output.ofType('alphasynth.countInFinished').length > 0, 200);

        expect(output.ofType('alphasynth.countInFinished').length).toBe(1);
    });

    it('count-in lasts a full bar (4 beats) before song starts', () => {
        const result2 = setupWithCountIn();
        const handler = result2.handler;
        const output = result2.output;
        const reader = result2.reader;

        handler.handleMessage({ cmd: 'alphasynth.play' });

        // Render WITHOUT consuming — just fill the ring buffer until countInFinished.
        let framesBeforeCountInFinished = 0;
        for (let i = 0; i < 500 && output.ofType('alphasynth.countInFinished').length === 0; i++) {
            handler.requestRender();
            output.drain();
            framesBeforeCountInFinished = reader.availableForRead() / 2;
        }

        // At 120 BPM, one bar = 4 beats × 22050 samples = 88200 frames.
        // The count-in should generate at least this much before the song starts.
        // Allow some tolerance for the extra blocks after the bar boundary.
        const expectedMinFrames = 22050 * 4; // full bar
        expect(framesBeforeCountInFinished).toBeGreaterThanOrEqual(expectedMinFrames);
    });

    it('count-in produces 4 audible clicks in 4/4 time', () => {
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        // Large buffer: holds entire count-in + song without needing consumption.
        const reader = ScriptedAudioSink.forMilliseconds(5000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);

        // Load a real soundfont so percussion voices produce audio.
        const sf2Ab = TestData.loadArrayBuffer('test-data/core/sonivox.sf2');
        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: sf2Ab });

        const midi = make4QuarterMidi();
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 0.8 });
        handler.handleMessage({ cmd: 'alphasynth.setMetronome', volume: 0.8 });
        output.clear();

        // Play and render WITHOUT consuming — just fill the ring buffer.
        handler.handleMessage({ cmd: 'alphasynth.play' });
        // Drive the render loop until countInFinished (no consumption needed).
        for (let i = 0; i < 500 && output.ofType('alphasynth.countInFinished').length === 0; i++) {
            handler.requestRender();
            output.drain();
        }

        expect(output.ofType('alphasynth.countInFinished').length).toBe(1);

        // Read all rendered audio from the ring buffer.
        const totalFloats = reader.availableForRead();
        const allAudio = new Float32Array(totalFloats);
        reader.read(allAudio, totalFloats);

        // At 120 BPM (500000 µs/beat), one beat = 22050 samples.
        // Check for audio energy in a window near each beat position.
        const samplesPerBeat = 22050;
        const windowSize = 2048; // ~46ms window after each beat
        let audibleBeats = 0;

        for (let beat = 0; beat < 4; beat++) {
            const startFrame = beat * samplesPerBeat;
            const startFloat = startFrame * 2; // stereo interleaved
            let energy = 0;
            for (let i = 0; i < windowSize * 2 && startFloat + i < allAudio.length; i++) {
                energy += allAudio[startFloat + i] * allAudio[startFloat + i];
            }
            if (energy > 0.001) {
                audibleBeats++;
            }
        }

        expect(audibleBeats).toBe(4);
    });

    it('after count-in, first position update is near tick 0', () => {
        const result3 = setupWithCountIn();
        const handler = result3.handler;
        const output = result3.output;
        const reader = result3.reader;

        handler.handleMessage({ cmd: 'alphasynth.play' });

        // Run through count-in + enough song to get a position update.
        // Position updates only fire once outputSample >= 0 (count-in audio drained).
        runUntil(
            handler,
            output,
            reader,
            () => {
                const pos = output.ofType('alphasynth.positionUpdate');
                // Look for a non-seek position update (from onSamplesPlayed, not loadMidi).
                return pos.some((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && !m.isSeek);
            },
            500
        );

        const posUpdates = output
            .ofType('alphasynth.positionUpdate')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && !m.isSeek);
        expect(posUpdates.length).toBeGreaterThan(0);
        const firstPos = posUpdates[0];
        if (firstPos.cmd === 'alphasynth.positionUpdate') {
            // The first non-seek position should be near tick 0 (within one beat).
            expect(firstPos.currentTick).toBeLessThan(TicksPerBeat);
        }
    });

    it('song plays to completion after count-in and fires finished', () => {
        const result4 = setupWithCountIn();
        const handler = result4.handler;
        const output = result4.output;
        const reader = result4.reader;

        handler.handleMessage({ cmd: 'alphasynth.play' });

        // Run through count-in + entire song.
        runUntil(handler, output, reader, () => output.ofType('alphasynth.finished').length > 0, 500);

        expect(output.ofType('alphasynth.finished').length).toBeGreaterThan(0);

        // The final stateChanged should be false (stopped).
        const stateMessages = output.ofType('alphasynth.stateChanged');
        const lastState = stateMessages[stateMessages.length - 1];
        if (lastState.cmd === 'alphasynth.stateChanged') {
            expect(lastState.isPlaying).toBe(false);
        }
    });

    it('position never exceeds endTick during full playback with count-in', () => {
        const result5 = setupWithCountIn();
        const handler = result5.handler;
        const output = result5.output;
        const reader = result5.reader;

        handler.handleMessage({ cmd: 'alphasynth.play' });

        // Run everything to completion.
        runUntil(handler, output, reader, () => output.ofType('alphasynth.finished').length > 0, 500);

        // Check all non-seek position updates: none should exceed endTick.
        const posUpdates = output
            .ofType('alphasynth.positionUpdate')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && !m.isSeek);
        for (const msg of posUpdates) {
            if (msg.cmd === 'alphasynth.positionUpdate' && msg.endTick > 0) {
                expect(msg.currentTick).toBeLessThanOrEqual(msg.endTick + 10);
            }
        }
    });
});

// ─── Loop transitions ───────────────────────────────────────────────

describe('SynthWorkerHandler — loop transitions', () => {
    /** Short MIDI: 0.1s at 1:1 tick→sample mapping. */
    function makeShortMidi(): MidiFile {
        return SynthWorkerHandlerTestHelpers.makeMidi(
            [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }],
            4410
        );
    }

    function setupForLoop(): HandlerRig {
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(1000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        const midi = makeShortMidi();
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        handler.handleMessage({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        output.clear();

        return { handler, output, reader };
    }

    it('loop sends finished event but continues playing', () => {
        const result6 = setupForLoop();
        const handler = result6.handler;
        const output = result6.output;
        const reader = result6.reader;

        handler.handleMessage({ cmd: 'alphasynth.play' });

        // Run until first 'finished' event.
        SynthWorkerHandlerTestHelpers.driveUntil(
            handler,
            output,
            reader,
            () => output.ofType('alphasynth.finished').length > 0,
            200
        );

        expect(output.ofType('alphasynth.finished').length).toBeGreaterThanOrEqual(1);

        // stateChanged(false) should NOT have been sent — player is still playing.
        const stopMessages = output
            .ofType('alphasynth.stateChanged')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged' && !m.isPlaying);
        expect(stopMessages.length).toBe(0);

        // After the finished event, render should still produce audio.
        output.clear();
        handler.requestRender();
        output.drain();
        expect(reader.availableForRead()).toBeGreaterThan(0);
    });

    it('looped position never reports negative ticks', () => {
        const result7 = setupForLoop();
        const handler = result7.handler;
        const output = result7.output;
        const reader = result7.reader;

        handler.handleMessage({ cmd: 'alphasynth.play' });

        // Run through first loop iteration and into the second.
        SynthWorkerHandlerTestHelpers.driveUntil(
            handler,
            output,
            reader,
            () => output.ofType('alphasynth.finished').length > 0,
            200
        );

        // Check all non-seek position updates: no negative ticks.
        const posUpdates = output
            .ofType('alphasynth.positionUpdate')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && !m.isSeek);
        for (const msg of posUpdates) {
            if (msg.cmd === 'alphasynth.positionUpdate') {
                expect(msg.currentTick).toBeGreaterThanOrEqual(0);
            }
        }
    });
});

// ─── Range boundaries ───────────────────────────────────────────────

describe('SynthWorkerHandler — range boundaries', () => {
    it('range boundary triggers finish when loop disabled', () => {
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(1000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        // 10s MIDI with range end at 5s (220500 ticks at 1:1 mapping).
        const midi = SynthWorkerHandlerTestHelpers.makeSimpleMidi();
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 0, endTick: 220500 });
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.play' });

        SynthWorkerHandlerTestHelpers.driveUntil(
            handler,
            output,
            reader,
            () => output.ofType('alphasynth.finished').length > 0,
            500
        );

        expect(output.ofType('alphasynth.finished').length).toBeGreaterThan(0);

        // stateChanged(false) should have been sent.
        const stopMessages = output
            .ofType('alphasynth.stateChanged')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged' && !m.isPlaying);
        expect(stopMessages.length).toBeGreaterThan(0);

        // All non-seek position updates should be within range + ramp tolerance.
        // The 80ms ramp generates ~3528 extra samples past the range boundary,
        // and position is clamped to _endSamples (full song), not the range end.
        // So positions can slightly exceed rangeEndTick during the ramp drain.
        const rampTolerance = Math.ceil(SynthWorkerHandlerTestHelpers.sampleRate * 0.08) + 128;
        const posUpdates = output
            .ofType('alphasynth.positionUpdate')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && !m.isSeek);
        for (const msg of posUpdates) {
            if (msg.cmd === 'alphasynth.positionUpdate') {
                expect(msg.currentTick).toBeLessThanOrEqual(220500 + rampTolerance);
            }
        }
    });

    it('range + loop repeats the range segment', () => {
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(1000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        const midi = SynthWorkerHandlerTestHelpers.makeSimpleMidi();
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        // Short range: 1s (44100 ticks at 1:1 mapping).
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 0, endTick: 44100 });
        handler.handleMessage({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.play' });

        // Run until at least 2 finished events (proves loop fired more than once).
        SynthWorkerHandlerTestHelpers.driveUntil(
            handler,
            output,
            reader,
            () => output.ofType('alphasynth.finished').length >= 2,
            500
        );

        expect(output.ofType('alphasynth.finished').length).toBeGreaterThanOrEqual(2);

        // stateChanged(false) should NOT have been sent — still playing.
        const stopMessages = output
            .ofType('alphasynth.stateChanged')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged' && !m.isPlaying);
        expect(stopMessages.length).toBe(0);
    });
});

// ─── Count-in edge cases ────────────────────────────────────────────

describe('SynthWorkerHandler — count-in edge cases', () => {
    const TicksPerBeat = 480;
    const Tempo = 500_000; // 120 BPM

    function make4QuarterMidi(): MidiFile {
        return {
            format: 0,
            ticksPerBeat: TicksPerBeat,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: Tempo }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            events: [
                { ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
                { ticks: TicksPerBeat, type: 'noteOn', channel: 0, key: 62, velocity: 100 },
                { ticks: TicksPerBeat * 2, type: 'noteOn', channel: 0, key: 64, velocity: 100 },
                { ticks: TicksPerBeat * 3, type: 'noteOn', channel: 0, key: 65, velocity: 100 }
            ],
            durationTicks: TicksPerBeat * 4,
            portCount: 1
        };
    }

    function setupWithCountIn(): HandlerRig {
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(3000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        const midi = make4QuarterMidi();
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 0.8 });
        handler.handleMessage({ cmd: 'alphasynth.setMetronome', volume: 0.8 });
        output.clear();

        return { handler, output, reader };
    }

    it('seek during count-in cancels count-in', () => {
        const result8 = setupWithCountIn();
        const handler = result8.handler;
        const output = result8.output;

        handler.handleMessage({ cmd: 'alphasynth.play' });

        // Seek immediately (before any render drains), cancelling the count-in.
        handler.handleMessage({ cmd: 'alphasynth.seek', tick: 960 });

        // No countInFinished should have been sent.
        expect(output.ofType('alphasynth.countInFinished').length).toBe(0);

        // The seek handler sends a position update with isSeek=true at the target tick.
        const seekUpdates = output
            .ofType('alphasynth.positionUpdate')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && m.isSeek);
        const seekPos = seekUpdates[seekUpdates.length - 1];
        if (seekPos.cmd === 'alphasynth.positionUpdate') {
            expect(seekPos.currentTick).toBe(960);
            expect(seekPos.isSeek).toBe(true);
        }
    });

    it('pause during count-in stops playback', () => {
        const result9 = setupWithCountIn();
        const handler = result9.handler;
        const output = result9.output;
        const reader = result9.reader;

        handler.handleMessage({ cmd: 'alphasynth.play' });

        // Drive a few render iterations (not enough to finish count-in).
        for (let i = 0; i < 5; i++) {
            handler.requestRender();
            output.drain();
        }

        // Consume some audio to make room for pause ramp.
        const available = reader.availableForRead();
        if (available > 0) {
            const buf = new Float32Array(available);
            reader.read(buf, available);
        }

        // Pause during count-in.
        handler.handleMessage({ cmd: 'alphasynth.pause' });
        output.drain();

        // stateChanged(false) should have been sent.
        const stopMessages = output
            .ofType('alphasynth.stateChanged')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged' && !m.isPlaying);
        expect(stopMessages.length).toBeGreaterThan(0);
    });
});

// ─── Stop during ramp ───────────────────────────────────────────────

describe('SynthWorkerHandler — stop during ramp', () => {
    it('stop during finish ramp resets cleanly', () => {
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(1000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        // Very short MIDI: 128 ticks.
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 128
        });
        output.clear();

        // Play and let the render loop detect end + start ramp.
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.drain();

        // Stop before output has consumed all frames.
        handler.handleMessage({ cmd: 'alphasynth.stop' });

        // stateChanged(false) should have been sent.
        const stopMessages = output
            .ofType('alphasynth.stateChanged')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged' && !m.isPlaying);
        expect(stopMessages.length).toBeGreaterThan(0);

        // Position should be reset to 0.
        const posMessages = output.ofType('alphasynth.positionUpdate');
        const lastPos = posMessages[posMessages.length - 1];
        if (lastPos.cmd === 'alphasynth.positionUpdate') {
            expect(lastPos.currentTick).toBe(0);
            expect(lastPos.isSeek).toBe(true);
        }

        // Requesting render after stop should not produce audio.
        const afterStop = reader.availableForRead();
        handler.requestRender();
        output.drain();
        expect(reader.availableForRead()).toBe(afterStop);
    });
});

// ─── loadBank / loadMidi / reset parity audit ──────────────────────

describe('SynthWorkerHandler — loadBank / loadMidi / reset parity', () => {
    function setupPlayingSimple(): HandlerRig {
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(1000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: SynthWorkerHandlerTestHelpers.makeSimpleMidi().events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 441000
        });
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.drain();

        return { handler, output, reader };
    }

    // T-C1: loadBank mid-play keeps playback alive and does not stop the engine.
    it('loadBank during playback does not emit stateChanged(false) (C.1 seamless swap)', () => {
        const sf2Ab = TestData.loadArrayBuffer('test-data/core/sonivox.sf2');

        const result10 = setupPlayingSimple();
        const handler = result10.handler;
        const output = result10.output;
        const reader = result10.reader;
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: sf2Ab });
        output.drain();

        // Seamless swap: no stateChanged(false), bankLoaded received.
        const stopMessages = output
            .ofType('alphasynth.stateChanged')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged' && !m.isPlaying);
        expect(stopMessages.length).toBe(0);
        expect(output.ofType('alphasynth.bankLoaded').length).toBe(1);

        // Render loop still producing audio after the bank swap.
        handler.requestRender();
        output.drain();
        expect(reader.availableForRead()).toBeGreaterThan(0);
    });

    // T-C2: loadMidi mid-play stops cleanly, flushes, and emits the new endTick.
    it('loadMidi during playback emits stateChanged(false) + flushes + new endTick (C.2)', () => {
        const result11 = setupPlayingSimple();
        const handler = result11.handler;
        const output = result11.output;
        const reader = result11.reader;
        output.clear();
        const flushesBefore = reader.flushFades.length;

        // Load a DIFFERENT MIDI with a different duration.
        const NewDurationTicks = 220500;
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: [{ ticks: 0, type: 'noteOn', channel: 0, key: 64, velocity: 100 }],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: NewDurationTicks
        });

        // stateChanged(false) must have been sent.
        const stopMessages = output
            .ofType('alphasynth.stateChanged')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged' && !m.isPlaying);
        expect(stopMessages.length).toBeGreaterThan(0);

        // A flush must have been issued (ring buffer cleared).
        expect(reader.flushFades.length).toBeGreaterThan(flushesBefore);

        // The final positionUpdate should be at tick 0 with the NEW endTick.
        const posUpdates = output.ofType('alphasynth.positionUpdate');
        expect(posUpdates.length).toBeGreaterThan(0);
        const last = posUpdates[posUpdates.length - 1];
        if (last.cmd === 'alphasynth.positionUpdate') {
            expect(last.currentTick).toBe(0);
            expect(last.endTick).toBe(NewDurationTicks);
            expect(last.isSeek).toBe(true);
        }

        // Render request post-load should NOT auto-generate audio (we are Idle).
        // Drain any consumption accounting so availableForRead reflects the flush.
        const afterFlush = reader.availableForRead();
        handler.requestRender();
        output.drain();
        expect(reader.availableForRead()).toBe(afterFlush);
    });

    // T-C3: stop → setVolume → loadMidi → play → no race on the applied volume.
    it('stop → setVolume → loadMidi → play carries the volume (C.8 race audit)', () => {
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(1000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        // Cold load + start + stop.
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: SynthWorkerHandlerTestHelpers.makeSimpleMidi().events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 441000
        });
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.drain();
        handler.handleMessage({ cmd: 'alphasynth.stop' });

        // Per-channel volume set between stop and loadMidi: the message is
        // simply applied to the Synthesizer. loadMidi + play do not clobber it.
        handler.handleMessage({ cmd: 'alphasynth.setVolume', channel: 0, volume: 0.25 });

        // Load a fresh MIDI and play. No exception, no drop.
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 44100
        });
        output.clear();
        handler.handleMessage({ cmd: 'alphasynth.play' });

        const stateMessages = output.ofType('alphasynth.stateChanged');
        expect(stateMessages.length).toBe(1);
        const sm0 = stateMessages[0];
        if (sm0.cmd === 'alphasynth.stateChanged') {
            expect(sm0.isPlaying).toBe(true);
        }
    });

    // T-C7: resetChannelStates does NOT change phase, position, or stop audio.
    it('resetChannelStates during playback keeps playing and does not emit a stop (C.7)', () => {
        const result12 = setupPlayingSimple();
        const handler = result12.handler;
        const output = result12.output;
        const reader = result12.reader;
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.resetChannelStates' });

        // No stateChanged / positionUpdate emitted — the message is a pure
        // state reset.
        expect(output.ofType('alphasynth.stateChanged').length).toBe(0);
        expect(output.ofType('alphasynth.positionUpdate').length).toBe(0);

        // Render still produces audio after reset.
        handler.requestRender();
        output.drain();
        expect(reader.availableForRead()).toBeGreaterThan(0);
    });

    // T-C6: setPortCount during playback kills voices but does not crash.
    it('setPortCount during playback does not crash and leaves the engine renderable (C.10)', () => {
        const result13 = setupPlayingSimple();
        const handler = result13.handler;
        const output = result13.output;
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.setPortCount', count: 2 });

        // Render a few more blocks — no exception.
        handler.requestRender();
        output.drain();
        expect(output.ofType('alphasynth.stateChanged').length).toBe(0);
    });
});

// ─── seek during count-in reaches the real song ─────────────────────

describe('SynthWorkerHandler — seek during count-in', () => {
    // Use a 2-bar song so its duration (2×4×480 = 3840 ticks) differs
    // from the 1-bar count-in (1920 ticks). Without the swap-on-seek fix,
    // a seek during count-in would report endTick=1920 (count-in); with
    // the fix the sequencer is swapped to the song and endTick=3840.
    const TicksPerBeat = 480;
    const Tempo = 500_000; // 120 BPM
    const DurationTicks = TicksPerBeat * 8; // 2 bars @ 4/4 = 3840 ticks

    function make2BarMidi(): MidiFile {
        return {
            format: 0,
            ticksPerBeat: TicksPerBeat,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: Tempo }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            events: [
                { ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
                { ticks: TicksPerBeat, type: 'noteOn', channel: 0, key: 62, velocity: 100 },
                { ticks: TicksPerBeat * 2, type: 'noteOn', channel: 0, key: 64, velocity: 100 },
                { ticks: TicksPerBeat * 3, type: 'noteOn', channel: 0, key: 65, velocity: 100 },
                { ticks: TicksPerBeat * 4, type: 'noteOn', channel: 0, key: 67, velocity: 100 },
                { ticks: TicksPerBeat * 5, type: 'noteOn', channel: 0, key: 69, velocity: 100 },
                { ticks: TicksPerBeat * 6, type: 'noteOn', channel: 0, key: 71, velocity: 100 },
                { ticks: TicksPerBeat * 7, type: 'noteOn', channel: 0, key: 72, velocity: 100 }
            ],
            durationTicks: DurationTicks,
            portCount: 1
        };
    }

    it('seek during count-in restarts count-in and reports the song-side target', () => {
        // The count-in restarts, now leading into the requested tick. The seek
        // positionUpdate surfaces that target (so the UI cursor reflects the
        // user's action), but endTick remains the count-in duration —
        // `countInFinished` has not been emitted yet.
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(3000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        const midi = make2BarMidi();
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 0.8 });
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.play' });
        handler.handleMessage({ cmd: 'alphasynth.seek', tick: 2400 });

        // countInFinished was NOT emitted — the count-in restarted, did not cancel.
        expect(output.ofType('alphasynth.countInFinished').length).toBe(0);

        const seekUpdates = output
            .ofType('alphasynth.positionUpdate')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && m.isSeek);
        expect(seekUpdates.length).toBeGreaterThan(0);
        const last = seekUpdates[seekUpdates.length - 1];
        if (last.cmd === 'alphasynth.positionUpdate') {
            // Song-side seek target is surfaced for the UI cursor.
            expect(last.currentTick).toBe(2400);
            // endTick stays at the count-in duration until the song takes over:
            // tick 2400 is beat 2 of bar 2, so one bar plus one beat of clicks.
            expect(last.endTick).toBe(480 * 5);
        }
    });

    it('song resumes at the seek target after the restarted count-in ends', () => {
        const handler = new SynthWorkerHandler();
        const output = new SynthWorkerHandlerMockOutput();
        // Generous ring so the full count-in can buffer without consumption.
        const reader = ScriptedAudioSink.forMilliseconds(5000, SynthWorkerHandlerTestHelpers.sampleRate);
        handler.init(reader, SynthWorkerHandlerTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        const midi = make2BarMidi();
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 0.8 });
        handler.handleMessage({ cmd: 'alphasynth.play' });
        handler.handleMessage({ cmd: 'alphasynth.seek', tick: 2400 });
        output.clear();

        // Drive render + consumption until count-in completes and the song
        // has produced at least one non-seek positionUpdate past tick 2400.
        let sawCountInFinished = false;
        for (let i = 0; i < 600; i++) {
            handler.requestRender();
            output.drain();
            const available = reader.availableForRead();
            if (available > 0) {
                const buf = new Float32Array(available);
                reader.read(buf, available);
            }
            if (output.ofType('alphasynth.countInFinished').length > 0) {
                sawCountInFinished = true;
            }
            const nonSeek = PositionUpdates.collect(output.ofType('alphasynth.positionUpdate')).filter(
                u => !u.isSeek && u.endTick === DurationTicks
            );
            if (sawCountInFinished && nonSeek.length > 0 && nonSeek[nonSeek.length - 1].currentTick >= 2400) {
                return;
            }
        }
        throw new Error('count-in never completed OR song never advanced past the seek target');
    });
});
