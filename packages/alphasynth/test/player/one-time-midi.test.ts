import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * One-Time MIDI Preview coverage.
 *
 * Exercises {@link SynthWorkerHandler} via the same mock-output pattern used
 * by `synth-worker-handler.test.ts`. 1 tick = 1 sample mapping
 * (ticksPerBeat=44100, tempo=1 000 000 µs/beat at 44100 Hz) simplifies the
 * tick / sample arithmetic in the expectations.
 */

// ─── Test helpers ────────────────────────────────────────────────────

/**
 * @internal
 */
class OneTimeMidiMockOutput implements SynthWorkerOutput {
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

    clear(): void {
        while (this.messages.length > 0) {
            this.messages.pop();
        }
    }
}

/**
 * @record
 *
 * @internal
 */
interface Harness {
    handler: SynthWorkerHandler;
    output: OneTimeMidiMockOutput;
    reader: ScriptedAudioSink;
}

/**
 * Static helpers for the one-time MIDI preview tests. Top-level
 * functions/consts are not transpilable to C#/Kotlin; statics on a class
 * lower cleanly.
 *
 * @internal
 */
class OneTimeMidiTestHelpers {
    static readonly sampleRate: number = 44100;
    static readonly ticksPerBeat: number = 44100;
    static readonly tempo: number = 1_000_000; // 60 BPM → 1 beat/sec at 44100 Hz.
    static readonly mainDurationTicks: number = 441000; // 10 seconds at 1:1 mapping.
    static readonly previewDurationTicks: number = 4410; // 100 ms at 1:1 mapping.

    /** A 10-second main MIDI with a single note-on at tick 0. */
    static mainEvents(): Array<MidiEvent> {
        return [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }];
    }

    /** A short one-time preview MIDI (~0.1 s). */
    static previewEvents(): Array<MidiEvent> {
        return [{ ticks: 0, type: 'noteOn', channel: 0, key: 64, velocity: 110 }];
    }

    /**
     * Drive render + consumption until `condition` returns true or iterations
     * exhausted. Consumes audio in ~100 ms chunks to mimic the real
     * AudioWorklet. Returns total frames consumed.
     */
    static driveUntil(
        handler: SynthWorkerHandler,
        output: OneTimeMidiMockOutput,
        reader: ScriptedAudioSink,
        condition: () => boolean,
        maxIterations: number
    ): number {
        const chunkFrames = Math.round(OneTimeMidiTestHelpers.sampleRate * 0.1);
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

    /** `isPreviewing` of every `previewChanged` message, in order. */
    static previewFlags(output: OneTimeMidiMockOutput): Array<number> {
        const flags: Array<number> = [];
        for (const m of output.messages) {
            if (m.cmd === 'alphasynth.previewChanged') {
                flags.push(m.isPreviewing ? 1 : 0);
            }
        }
        return flags;
    }

    static makeHarness(): Harness {
        const handler = new SynthWorkerHandler();
        const output = new OneTimeMidiMockOutput();
        const reader = ScriptedAudioSink.forMilliseconds(1500, OneTimeMidiTestHelpers.sampleRate);
        handler.init(reader, OneTimeMidiTestHelpers.sampleRate, output);
        reader.attach(handler, output);
        output.clear();

        // Load main MIDI once per harness; count-in and metronome disabled by default.
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: OneTimeMidiTestHelpers.mainEvents(),
            tempoMap: [{ ticks: 0, microsecondsPerBeat: OneTimeMidiTestHelpers.tempo }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: OneTimeMidiTestHelpers.ticksPerBeat,
            durationTicks: OneTimeMidiTestHelpers.mainDurationTicks
        });
        output.clear();

        return { handler, output, reader };
    }

    static sendPlayOneTime(
        handler: SynthWorkerHandler,
        durationTicks: number = OneTimeMidiTestHelpers.previewDurationTicks
    ): void {
        handler.handleMessage({
            cmd: 'alphasynth.playOneTime',
            events: OneTimeMidiTestHelpers.previewEvents(),
            tempoMap: [{ ticks: 0, microsecondsPerBeat: OneTimeMidiTestHelpers.tempo }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: OneTimeMidiTestHelpers.ticksPerBeat,
            durationTicks: durationTicks
        });
    }
}

// ─── Tests ───────────────────────────────────────────────────────────

describe('SynthWorkerHandler — one-time MIDI preview', () => {
    let harness: Harness;

    function setupEach(): void {
        harness = OneTimeMidiTestHelpers.makeHarness();
    }

    it('plays preview then restores main tick and emits oneTimeFinished', () => {
        setupEach();
        const result1 = harness;
        const handler = result1.handler;
        const output = result1.output;
        const reader = result1.reader;

        // Simulate the editing context: main is idle (just loaded), host seeks
        // to tick 5000 to position the editor cursor, then requests preview.
        handler.handleMessage({ cmd: 'alphasynth.seek', tick: 5000 });
        output.clear();

        OneTimeMidiTestHelpers.sendPlayOneTime(handler);

        // Run the preview to natural end.
        OneTimeMidiTestHelpers.driveUntil(
            handler,
            output,
            reader,
            () => output.ofType('alphasynth.oneTimeFinished').length > 0,
            500
        );

        expect(output.ofType('alphasynth.oneTimeFinished').length).toBe(1);

        // Final seek-flagged position update should carry the restored tick.
        const posUpdates = output
            .ofType('alphasynth.positionUpdate')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && m.isSeek);
        const final = posUpdates[posUpdates.length - 1];
        if (final.cmd === 'alphasynth.positionUpdate') {
            expect(final.currentTick).toBe(5000);
            // Main MIDI endTick must be restored (not the preview's 4410).
            expect(final.endTick).toBe(OneTimeMidiTestHelpers.mainDurationTicks);
        }

        // No natural-end `finished` (that message is reserved for main end).
        expect(output.ofType('alphasynth.finished').length).toBe(0);
    });

    it('[BUG-403] a zero-duration preview (all events at tick 0) finishes immediately and restores the main song', () => {
        setupEach();
        const handler = harness.handler;
        const output = harness.output;
        const reader = harness.reader;

        handler.handleMessage({ cmd: 'alphasynth.seek', tick: 5000 });
        output.clear();

        OneTimeMidiTestHelpers.sendPlayOneTime(handler, 0);
        OneTimeMidiTestHelpers.driveUntil(
            handler,
            output,
            reader,
            () => output.ofType('alphasynth.oneTimeFinished').length > 0,
            100
        );

        expect(output.ofType('alphasynth.oneTimeFinished').length).toBe(1);
        // The main song was paused throughout: no state change, only the preview flag.
        expect(output.ofType('alphasynth.stateChanged').length).toBe(0);
        expect(OneTimeMidiTestHelpers.previewFlags(output)).toEqual([1, 0]);
        const pos = output
            .ofType('alphasynth.positionUpdate')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && m.isSeek);
        const final = pos[pos.length - 1];
        if (final.cmd === 'alphasynth.positionUpdate') {
            expect(final.currentTick).toBe(5000);
            expect(final.endTick).toBe(OneTimeMidiTestHelpers.mainDurationTicks);
        }
    });

    it('[PAR-108] playOneTime while main is playing pauses main, plays the preview, then returns to the paused position', () => {
        // alphaTab AlphaSynth.ts:387-406: playOneTimeMidiFile pauses the main playback
        // (stateChanged(Paused, stopped=false)) and plays the preview; its end restores main.
        setupEach();
        const handler = harness.handler;
        const output = harness.output;
        const reader = harness.reader;

        handler.handleMessage({ cmd: 'alphasynth.play' });
        OneTimeMidiTestHelpers.driveUntil(handler, output, reader, () => false, 10);
        const pos = output.ofType('alphasynth.positionUpdate');
        const last = pos[pos.length - 1];
        const mainTick = last.cmd === 'alphasynth.positionUpdate' ? last.currentTick : -1;
        expect(mainTick).toBeGreaterThan(20000);
        output.clear();

        OneTimeMidiTestHelpers.sendPlayOneTime(handler);

        // The main song pauses; the preview is not a main-song state (alphaTab
        // sends no stateChanged for it).
        const states = output.ofType('alphasynth.stateChanged');
        expect(states.length).toBe(1);
        const s0 = states[0];
        if (s0.cmd === 'alphasynth.stateChanged') {
            expect(s0.isPlaying).toBe(false);
            expect(s0.stopped).toBe(false);
        }
        expect(OneTimeMidiTestHelpers.previewFlags(output)).toEqual([1]);

        OneTimeMidiTestHelpers.driveUntil(
            handler,
            output,
            reader,
            () => output.ofType('alphasynth.oneTimeFinished').length > 0,
            100
        );
        expect(output.ofType('alphasynth.oneTimeFinished').length).toBe(1);
        const after = output.ofType('alphasynth.positionUpdate');
        const restored = after[after.length - 1];
        if (restored.cmd === 'alphasynth.positionUpdate') {
            // The main position the output had reached (one report interval of slack).
            expect(Math.abs(restored.currentTick - mainTick)).toBeLessThanOrEqual(4410);
            expect(restored.endTick).toBe(OneTimeMidiTestHelpers.mainDurationTicks);
        }
    });

    it('re-entrance: second playOneTime replaces the first, only one oneTimeFinished', () => {
        setupEach();
        const result3 = harness;
        const handler = result3.handler;
        const output = result3.output;
        const reader = result3.reader;

        handler.handleMessage({ cmd: 'alphasynth.seek', tick: 7777 });
        output.clear();

        // First preview — 2 s so we can start a re-entrant second preview
        // before the first's natural end fires.
        const LongPreviewTicks = 44100 * 2;
        OneTimeMidiTestHelpers.sendPlayOneTime(handler, LongPreviewTicks);

        // One render pass is enough to transition into OneTime; no consumption
        // means the sequencer barely advances past block 0.
        handler.requestRender();
        output.drain();

        const finishedAfterFirst = output.ofType('alphasynth.oneTimeFinished').length;
        expect(finishedAfterFirst).toBe(0);
        output.clear();

        // Re-entrant second preview — short (default ~0.1 s) so it finishes quickly.
        OneTimeMidiTestHelpers.sendPlayOneTime(handler);

        OneTimeMidiTestHelpers.driveUntil(
            handler,
            output,
            reader,
            () => output.ofType('alphasynth.oneTimeFinished').length > 0,
            500
        );

        // Exactly one `oneTimeFinished` (from the second preview).
        expect(output.ofType('alphasynth.oneTimeFinished').length).toBe(1);

        // Saved main tick captured from the first call must still be honoured
        // after the second preview's natural end.
        const seekUpdates = output
            .ofType('alphasynth.positionUpdate')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && m.isSeek);
        const final = seekUpdates[seekUpdates.length - 1];
        if (final.cmd === 'alphasynth.positionUpdate') {
            expect(final.currentTick).toBe(7777);
        }
    });

    it('stop during preview cancels without firing oneTimeFinished', () => {
        setupEach();
        const result4 = harness;
        const handler = result4.handler;
        const output = result4.output;
        const reader = result4.reader;

        handler.handleMessage({ cmd: 'alphasynth.seek', tick: 3333 });
        output.clear();

        OneTimeMidiTestHelpers.sendPlayOneTime(handler);

        // Drive a few blocks but do NOT let it finish.
        for (let i = 0; i < 3; i++) {
            handler.requestRender();
            output.drain();
        }
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.stop' });

        // stateChanged(false) sent; oneTimeFinished NOT sent (per §9 "natural-end only").
        expect(output.ofType('alphasynth.oneTimeFinished').length).toBe(0);
        const stopMessages = output
            .ofType('alphasynth.stateChanged')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged' && !m.isPlaying);
        expect(stopMessages.length).toBeGreaterThan(0);

        // Position is reset to main tick 0 (stop semantics, not preview-restore).
        const seekUpdates = output
            .ofType('alphasynth.positionUpdate')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && m.isSeek);
        const last = seekUpdates[seekUpdates.length - 1];
        if (last.cmd === 'alphasynth.positionUpdate') {
            expect(last.currentTick).toBe(0);
            expect(last.endTick).toBe(OneTimeMidiTestHelpers.mainDurationTicks);
        }

        // No audio is produced after stop.
        const afterStop = reader.availableForRead();
        handler.requestRender();
        output.drain();
        expect(reader.availableForRead()).toBe(afterStop);
    });

    it('loop-enabled setting persists across a preview', () => {
        setupEach();
        const result5 = harness;
        const handler = result5.handler;
        const output = result5.output;
        const reader = result5.reader;

        handler.handleMessage({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        output.clear();

        OneTimeMidiTestHelpers.sendPlayOneTime(handler);
        OneTimeMidiTestHelpers.driveUntil(
            handler,
            output,
            reader,
            () => output.ofType('alphasynth.oneTimeFinished').length > 0,
            500
        );

        expect(output.ofType('alphasynth.oneTimeFinished').length).toBe(1);
        // Preview did NOT loop (its run to completion fired exactly one finish
        // signal), and the loop-enabled setting on the handler is still true —
        // we can't read that from messages, but the lack of a repeated
        // `oneTimeFinished` after many more render cycles proves the preview
        // did not enter the loop branch.
        OneTimeMidiTestHelpers.driveUntil(handler, output, reader, () => false, 20);
        expect(output.ofType('alphasynth.oneTimeFinished').length).toBe(1);
    });

    it('playback range is ignored during preview (plays preview fully)', () => {
        setupEach();
        const result6 = harness;
        const handler = result6.handler;
        const output = result6.output;
        const reader = result6.reader;

        // Set a tiny range that would cut the preview short if enforced.
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 100, endTick: 500 });
        output.clear();

        // Preview is 4410 ticks — well past the range end.
        OneTimeMidiTestHelpers.sendPlayOneTime(handler, 4410);
        OneTimeMidiTestHelpers.driveUntil(
            handler,
            output,
            reader,
            () => output.ofType('alphasynth.oneTimeFinished').length > 0,
            500
        );

        expect(output.ofType('alphasynth.oneTimeFinished').length).toBe(1);
    });

    it('[SEAM-107] a preview reports no stateChanged or positionUpdate until the main position returns', () => {
        setupEach();
        const handler = harness.handler;
        const output = harness.output;
        const reader = harness.reader;

        handler.handleMessage({ cmd: 'alphasynth.seek', tick: 3000 });
        output.clear();

        // 1 s preview: several position report intervals pass while it plays.
        OneTimeMidiTestHelpers.sendPlayOneTime(handler, 44100);
        OneTimeMidiTestHelpers.driveUntil(
            handler,
            output,
            reader,
            () => output.ofType('alphasynth.oneTimeFinished').length > 0,
            200
        );
        expect(output.ofType('alphasynth.oneTimeFinished').length).toBe(1);
        expect(output.ofType('alphasynth.stateChanged').length).toBe(0);
        expect(OneTimeMidiTestHelpers.previewFlags(output)).toEqual([1, 0]);

        // The only position is the restored main position, after the preview ended.
        const cmds = output.messages.map((m: AlphaSynthWorkerMessage) => m.cmd);
        const positions = output.ofType('alphasynth.positionUpdate');
        expect(positions.length).toBe(1);
        let lastPreviewChanged = -1;
        for (let i = 0; i < cmds.length; i++) {
            if (cmds[i] === 'alphasynth.previewChanged') {
                lastPreviewChanged = i;
            }
        }
        expect(cmds.indexOf('alphasynth.positionUpdate')).toBeGreaterThan(lastPreviewChanged);
        const p = positions[0];
        if (p.cmd === 'alphasynth.positionUpdate') {
            expect(p.currentTick).toBe(3000);
            expect(p.endTick).toBe(OneTimeMidiTestHelpers.mainDurationTicks);
        }
    });

    it('[SEAM-107] stop during a preview reports the stop and the preview end', () => {
        setupEach();
        const handler = harness.handler;
        const output = harness.output;
        const reader = harness.reader;

        OneTimeMidiTestHelpers.sendPlayOneTime(handler, 44100);
        OneTimeMidiTestHelpers.driveUntil(handler, output, reader, () => false, 3);
        handler.handleMessage({ cmd: 'alphasynth.stop' });

        expect(OneTimeMidiTestHelpers.previewFlags(output)).toEqual([1, 0]);
        const states = output.ofType('alphasynth.stateChanged');
        expect(states.length).toBe(1);
        const s0 = states[0];
        if (s0.cmd === 'alphasynth.stateChanged') {
            expect(s0.isPlaying).toBe(false);
            expect(s0.stopped).toBe(true);
        }
        expect(output.ofType('alphasynth.oneTimeFinished').length).toBe(0);
    });
});

describe('SynthWorkerHandler — one-time precondition matrix', () => {
    it('[PAR-108] playOneTime during the pause fade completes the pause and plays the preview', () => {
        const harness = OneTimeMidiTestHelpers.makeHarness();
        const handler = harness.handler;
        const output = harness.output;
        const reader = harness.reader;

        handler.handleMessage({ cmd: 'alphasynth.play' });
        OneTimeMidiTestHelpers.driveUntil(handler, output, reader, () => false, 3);
        handler.handleMessage({ cmd: 'alphasynth.pause' });
        // The fade report has not arrived: the pause is still pending.
        output.clear();

        handler.handleMessage({
            cmd: 'alphasynth.playOneTime',
            events: OneTimeMidiTestHelpers.previewEvents(),
            tempoMap: [{ ticks: 0, microsecondsPerBeat: OneTimeMidiTestHelpers.tempo }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: OneTimeMidiTestHelpers.ticksPerBeat,
            durationTicks: OneTimeMidiTestHelpers.previewDurationTicks
        });

        const playing = output
            .ofType('alphasynth.stateChanged')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged' && m.isPlaying);
        expect(playing.length).toBe(0);
        expect(OneTimeMidiTestHelpers.previewFlags(output)).toEqual([1]);
        OneTimeMidiTestHelpers.driveUntil(
            handler,
            output,
            reader,
            () => output.ofType('alphasynth.oneTimeFinished').length > 0,
            100
        );
        expect(output.ofType('alphasynth.oneTimeFinished').length).toBe(1);
    });
});
