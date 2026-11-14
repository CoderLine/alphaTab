import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { AuditRender } from 'test/test-helpers/AuditRender';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * SynthWorkerHandler against a scripted {@link ScriptedAudioSink}: render-ahead
 * to the sink's buffer fill, refill on credit, commit before the finish drain,
 * flush epochs on position reports, and pause as a consumer-side fade followed
 * by a seek to the frames actually played.
 */

/**
 * @internal
 */
class SinkTestOutput implements SynthWorkerOutput {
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
        while (this._pending.length > 0 && iterations < 1000) {
            this._pending.shift()!();
            iterations++;
        }
    }

    runOne(): void {
        if (this._pending.length > 0) {
            this._pending.shift()!();
        }
    }

    ofType(cmd: string): Array<AlphaSynthWorkerMessage> {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd);
    }
}

/**
 * @record
 *
 * @internal
 */
interface SinkRig {
    handler: SynthWorkerHandler;
    output: SinkTestOutput;
    sink: ScriptedAudioSink;
}

/**
 * @internal
 */
class SinkTestHelpers {
    static readonly sampleRate: number = 44100;
    /** 11 chunks of 1024 frames ≈ 255 ms: the web default target fill (bufferTime / 2). */
    static readonly chunkFrames: number = 1024;
    static readonly capacityFrames: number = 11 * 1024;

    /** 1 tick = 1 frame (ticksPerBeat 44100 at 60 BPM, 44.1 kHz); one held note. */
    static setup(durationTicks: number, playFade: boolean): SinkRig {
        const handler = new SynthWorkerHandler();
        const output = new SinkTestOutput();
        const sink = new ScriptedAudioSink(SinkTestHelpers.capacityFrames, SinkTestHelpers.chunkFrames, playFade);
        handler.init(sink, SinkTestHelpers.sampleRate, output);
        sink.attach(handler, output);
        handler.handleMessage({
            cmd: 'alphasynth.loadBank',
            buffer: AuditRender.buildBank({ loopStart: 100, loopEnd: 1900 })
        });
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
        return { handler: handler, output: output, sink: sink };
    }

    /** Consumes `frames` in 128-frame quanta, letting the handler refill after each. */
    static play(rig: SinkRig, frames: number): void {
        for (let done = 0; done < frames; done += 128) {
            rig.output.drain();
            rig.sink.consume(128, null);
        }
        rig.output.drain();
    }

    static lastPosition(rig: SinkRig): AlphaSynthWorkerMessage | null {
        const pos = rig.output.ofType('alphasynth.positionUpdate');
        return pos.length > 0 ? pos[pos.length - 1] : null;
    }

    static lastTick(rig: SinkRig): number {
        const last = SinkTestHelpers.lastPosition(rig);
        return last !== null && last.cmd === 'alphasynth.positionUpdate' ? last.currentTick : -1;
    }

    static nonSeekTicksAfter(rig: SinkRig, from: number): Array<number> {
        const ticks: Array<number> = [];
        for (let i = from; i < rig.output.messages.length; i++) {
            const m = rig.output.messages[i];
            if (m.cmd === 'alphasynth.positionUpdate' && !m.isSeek) {
                ticks.push(m.currentTick);
            }
        }
        return ticks;
    }
}

describe('SynthWorkerHandler on ISynthAudioSink — render ahead', () => {
    it('fills the sink to its buffer fill in bursts of at most 16 blocks', () => {
        const rig = SinkTestHelpers.setup(441000, false);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });

        // The first pending callbacks are the flush reports and one render burst.
        for (let i = 0; i < 3 && rig.sink.heldFrames === 0; i++) {
            rig.output.runOne();
        }
        expect(rig.sink.heldFrames).toBe(16 * 128);

        rig.output.drain();
        expect(rig.sink.heldFrames).toBe(SinkTestHelpers.capacityFrames);
        expect(rig.sink.writableFrames).toBe(0);
    });

    it('refills exactly the frames the consumer returned', () => {
        const rig = SinkTestHelpers.setup(441000, false);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        rig.output.drain();

        const played = rig.sink.consume(3000, null);
        expect(played).toBe(3000);
        expect(rig.sink.heldFrames).toBe(SinkTestHelpers.capacityFrames - 3000);

        rig.output.drain();
        // Whole chunks only: 3000 freed frames allow 2 more full chunks (2048) plus 7 blocks in the next one.
        expect(rig.sink.writableFrames).toBeLessThan(128);
        expect(rig.sink.heldFrames).toBe(SinkTestHelpers.capacityFrames - 3000 + 23 * 128);
    });

    it('commits the last partial chunk so the finish drain completes', () => {
        // 5000 frames of content + 80 ms ramp: the last chunk is partial.
        const rig = SinkTestHelpers.setup(5000, false);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        for (let i = 0; i < 200 && rig.output.ofType('alphasynth.finished').length === 0; i++) {
            SinkTestHelpers.play(rig, 1024);
        }
        expect(rig.sink.partialCommits).toBeGreaterThan(0);
        expect(rig.output.ofType('alphasynth.finished').length).toBe(1);
        expect(rig.sink.underrunFrames).toBeGreaterThan(0);
    });
});

describe('SynthWorkerHandler on ISynthAudioSink — flush epochs', () => {
    it('ignores a report of the pre-seek epoch that arrives after the seek', () => {
        const rig = SinkTestHelpers.setup(441000, false);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        SinkTestHelpers.play(rig, 22050);
        const oldEpoch = rig.sink.epoch;

        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 4410 });
        expect(rig.sink.producerEpoch).toBe(oldEpoch + 1);
        const afterSeek = rig.output.messages.length;
        // A report the consumer posted before it saw the flush.
        rig.handler.onSamplesPlayed(oldEpoch, 30000);
        expect(SinkTestHelpers.nonSeekTicksAfter(rig, afterSeek).length).toBe(0);

        SinkTestHelpers.play(rig, 4410);
        const ticks = SinkTestHelpers.nonSeekTicksAfter(rig, afterSeek);
        expect(ticks.length).toBeGreaterThan(0);
        for (const t of ticks) {
            expect(t).toBeGreaterThanOrEqual(4410);
            expect(t).toBeLessThanOrEqual(4410 + 4410);
        }
    });

    it('a seek during the count-in flushes and drops count-in reports of the old epoch', () => {
        const rig = SinkTestHelpers.setup(441000, false);
        rig.handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 0.8 });
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        SinkTestHelpers.play(rig, 44100);
        const oldEpoch = rig.sink.epoch;
        const flushes = rig.sink.flushFades.length;

        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 88200 });
        expect(rig.sink.flushFades.length).toBe(flushes + 1);
        expect(rig.sink.flushFades[flushes]).toBe(Math.round(44100 * 0.003));
        const afterSeek = rig.output.messages.length;
        rig.handler.onSamplesPlayed(oldEpoch, 400000);
        expect(SinkTestHelpers.nonSeekTicksAfter(rig, afterSeek).length).toBe(0);

        // The restarted count-in bar (4 s) still hands over to the song.
        for (let i = 0; i < 60 && rig.output.ofType('alphasynth.countInFinished').length === 0; i++) {
            SinkTestHelpers.play(rig, 4410);
        }
        expect(rig.output.ofType('alphasynth.countInFinished').length).toBe(1);
    });

    it('[BUG-401] a seek during the count-in reports no song position until the count-in audio has played', () => {
        // 60 BPM 4/4: tick 88200 is beat 3, so the restarted count-in is one bar plus
        // two beats = 6 clicks = 264600 frames (alphaTab count-in alignment).
        const rig = SinkTestHelpers.setup(441000, false);
        rig.handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 0.8 });
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        SinkTestHelpers.play(rig, 44100);
        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 88200 });
        const from = rig.output.messages.length;

        let consumed = 0;
        let firstAt = -1;
        for (let i = 0; i < 80 && firstAt < 0; i++) {
            SinkTestHelpers.play(rig, 4410);
            consumed += 4410;
            if (SinkTestHelpers.nonSeekTicksAfter(rig, from).length > 0) {
                firstAt = consumed;
            }
        }
        expect(rig.output.ofType('alphasynth.countInFinished').length).toBe(1);
        expect(firstAt).toBeGreaterThanOrEqual(264600);
        SinkTestHelpers.play(rig, 22050);
        const ticks = SinkTestHelpers.nonSeekTicksAfter(rig, from);
        expect(ticks[0]).toBeGreaterThanOrEqual(88200);
        expect(ticks[0]).toBeLessThan(88200 + 4410 + 2 * 1024);
        for (const t of ticks) {
            expect(t).toBeGreaterThanOrEqual(88200);
        }
    });

    it('[BUG-402] a looped playback range reports the range tail before each wrap, never the song end', () => {
        const rig = SinkTestHelpers.setup(441000, false);
        rig.handler.handleMessage({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        rig.handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 44100, endTick: 66150 });
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        const from = rig.output.messages.length;
        const finishedBefore = rig.output.ofType('alphasynth.finished').length;

        SinkTestHelpers.play(rig, 22050 * 4);
        const ticks = SinkTestHelpers.nonSeekTicksAfter(rig, from);
        let wraps = 0;
        let tail = 0;
        for (let i = 0; i < ticks.length; i++) {
            expect(ticks[i]).toBeGreaterThanOrEqual(44100);
            expect(ticks[i]).toBeLessThanOrEqual(66150 + 128);
            if (ticks[i] > 66150 - 4410) {
                tail++;
            }
            if (i > 0 && ticks[i] < ticks[i - 1]) {
                wraps++;
            }
        }
        expect(wraps).toBeGreaterThanOrEqual(3);
        expect(tail).toBeGreaterThanOrEqual(3);
        // alphaTab reports `finished` per loop pass when the output reaches the loop point.
        expect(rig.output.ofType('alphasynth.finished').length - finishedBefore).toBe(wraps);
    });

    it('a seamless loop does not flush and positions wrap to the start', () => {
        const rig = SinkTestHelpers.setup(22050, false);
        rig.handler.handleMessage({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        const flushes = rig.sink.flushFades.length;
        const from = rig.output.messages.length;

        SinkTestHelpers.play(rig, 22050 * 3);
        expect(rig.sink.flushFades.length).toBe(flushes);
        const ticks = SinkTestHelpers.nonSeekTicksAfter(rig, from);
        let wraps = 0;
        for (let i = 1; i < ticks.length; i++) {
            expect(ticks[i]).toBeLessThanOrEqual(22050);
            if (ticks[i] < ticks[i - 1]) {
                wraps++;
            }
        }
        expect(wraps).toBeGreaterThanOrEqual(2);
    });

    it('[BUG-400] the end of a one-time preview plays its buffered tail; stale preview reports do not move the main position', () => {
        const rig = SinkTestHelpers.setup(441000, false);
        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 10000 });
        const preview: Array<MidiEvent> = [{ ticks: 0, type: 'noteOn', channel: 0, key: 64, velocity: 100 }];
        rig.handler.handleMessage({
            cmd: 'alphasynth.playOneTime',
            events: preview,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 8820
        });
        const previewEpoch = rig.sink.producerEpoch;
        let consumed = 0;
        for (let i = 0; i < 40 && rig.output.ofType('alphasynth.oneTimeFinished').length === 0; i++) {
            SinkTestHelpers.play(rig, 1024);
            consumed += 1024;
        }
        expect(rig.output.ofType('alphasynth.oneTimeFinished').length).toBe(1);
        // The sink is filled ~255 ms ahead; the preview (200 ms) returns only after
        // the output played all of it, and the restore flush finds nothing to drop.
        expect(consumed).toBeGreaterThanOrEqual(8820);
        expect(rig.sink.underrunFrames).toBeGreaterThan(0);
        expect(rig.sink.producerEpoch).toBe(previewEpoch + 1);
        expect(SinkTestHelpers.lastTick(rig)).toBe(10000);

        const after = rig.output.messages.length;
        rig.handler.onSamplesPlayed(previewEpoch, 8000);
        SinkTestHelpers.play(rig, 4410);
        expect(rig.output.messages.length).toBe(after);
        expect(rig.sink.heldFrames).toBe(0);
    });
});

describe('SynthWorkerHandler on ISynthAudioSink — position cadence', () => {
    it('reports the first position with the first chunk played after play, then every 50 ms of played audio', () => {
        const rig = SinkTestHelpers.setup(441000, false);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        rig.output.drain();
        const from = rig.output.messages.length;

        // 1 tick = 1 frame; the 50 ms interval is 2205 frames, longer than one 1024-frame chunk.
        rig.sink.consume(1024, null);
        rig.output.drain();
        expect(SinkTestHelpers.nonSeekTicksAfter(rig, from)).toEqual([1024]);

        rig.sink.consume(1024, null);
        rig.output.drain();
        rig.sink.consume(1024, null);
        rig.output.drain();
        expect(SinkTestHelpers.nonSeekTicksAfter(rig, from)).toEqual([1024]);

        rig.sink.consume(1024, null);
        rig.output.drain();
        expect(SinkTestHelpers.nonSeekTicksAfter(rig, from)).toEqual([1024, 4096]);
    });

    it('reports the first position with the first chunk played after a seek', () => {
        const rig = SinkTestHelpers.setup(441000, false);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        SinkTestHelpers.play(rig, 22050);

        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 44100 });
        rig.output.drain();
        const from = rig.output.messages.length;
        rig.sink.consume(1024, null);
        rig.output.drain();
        expect(SinkTestHelpers.nonSeekTicksAfter(rig, from)).toEqual([44100 + 1024]);
    });
});

describe('SynthWorkerHandler on ISynthAudioSink — pause at the output', () => {
    it('pause stops generation, fades the heard audio over 80 ms, then seeks to the frames played', () => {
        const rig = SinkTestHelpers.setup(441000, true);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        SinkTestHelpers.play(rig, 22016);
        const heard = rig.sink.played;
        expect(heard).toBe(22016);

        rig.handler.handleMessage({ cmd: 'alphasynth.pause' });
        const fade = Math.round(44100 * 0.08);
        expect(rig.sink.flushFades[rig.sink.flushFades.length - 1]).toBe(fade);
        const states = rig.output.ofType('alphasynth.stateChanged');
        const lastState = states[states.length - 1];
        expect(lastState.cmd === 'alphasynth.stateChanged' && !lastState.isPlaying).toBe(true);
        expect(rig.sink.isFading).toBe(true);

        // The fade plays the audio that was queued behind the playhead.
        const out = new Float32Array(8192 * 2);
        let audible = 0;
        for (let q = 0; q < 64; q++) {
            rig.output.drain();
            const block = new Float32Array(256);
            const n = rig.sink.consume(128, block);
            out.set(block, q * 256);
            if (n > 0) {
                audible += n;
            }
        }
        rig.output.drain();
        expect(audible).toBe(fade);
        let tailPeak = 0;
        for (let i = fade * 2; i < out.length; i++) {
            tailPeak = Math.max(tailPeak, Math.abs(out[i]));
        }
        expect(tailPeak).toBe(0);
        let headPeak = 0;
        for (let i = 0; i < 256; i++) {
            headPeak = Math.max(headPeak, Math.abs(out[i]));
        }
        let endPeak = 0;
        for (let i = (fade - 64) * 2; i < fade * 2; i++) {
            endPeak = Math.max(endPeak, Math.abs(out[i]));
        }
        expect(headPeak).toBeGreaterThan(0.01);
        expect(endPeak).toBeLessThan(headPeak * 0.05);

        // Position lands on the frames heard through the end of the fade; nothing is rendered while paused.
        const last = SinkTestHelpers.lastPosition(rig);
        expect(last !== null && last.cmd === 'alphasynth.positionUpdate' && last.isSeek).toBe(true);
        expect(SinkTestHelpers.lastTick(rig)).toBe(heard + fade);
        expect(rig.sink.heldFrames).toBe(0);

        // Resume continues from there.
        const before = rig.output.messages.length;
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        SinkTestHelpers.play(rig, 4410);
        const ticks = SinkTestHelpers.nonSeekTicksAfter(rig, before);
        expect(ticks.length).toBeGreaterThan(0);
        expect(ticks[0]).toBeGreaterThanOrEqual(heard + fade);
        expect(ticks[0]).toBeLessThanOrEqual(heard + fade + 4410);
    });

    it('[PAR-101] a seek issued while the pause fade is running keeps the player paused', () => {
        const rig = SinkTestHelpers.setup(441000, true);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        SinkTestHelpers.play(rig, 44100);

        rig.handler.handleMessage({ cmd: 'alphasynth.pause' });
        const seekTick = 22050;
        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: seekTick });
        const afterSeek = rig.output.messages.length;
        SinkTestHelpers.play(rig, 44100 * 6);

        const later = rig.output.messages.slice(afterSeek);
        const advanced = later.filter(
            (m: AlphaSynthWorkerMessage) =>
                m.cmd === 'alphasynth.positionUpdate' && !m.isSeek && m.currentTick > seekTick + 128
        );
        expect(advanced.length).toBe(0);
        expect(later.filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.finished').length).toBe(0);
        expect(SinkTestHelpers.lastTick(rig)).toBe(seekTick);
        expect(rig.sink.heldFrames).toBe(0);

        // Paused means idle: an editor preview is accepted.
        const preview: Array<MidiEvent> = [{ ticks: 0, type: 'noteOn', channel: 0, key: 64, velocity: 100 }];
        rig.handler.handleMessage({
            cmd: 'alphasynth.playOneTime',
            events: preview,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 4410
        });
        const started = rig.output
            .ofType('alphasynth.stateChanged')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged' && m.isPlaying);
        expect(started.length).toBeGreaterThan(0);
    });

    it('seek while paused moves the position only; play resumes from the seek target', () => {
        const rig = SinkTestHelpers.setup(441000, true);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        SinkTestHelpers.play(rig, 44100);
        rig.handler.handleMessage({ cmd: 'alphasynth.pause' });
        SinkTestHelpers.play(rig, 8192);

        rig.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 200000 });
        SinkTestHelpers.play(rig, 8192);
        expect(rig.sink.heldFrames).toBe(0);
        expect(SinkTestHelpers.lastTick(rig)).toBe(200000);

        const before = rig.output.messages.length;
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        SinkTestHelpers.play(rig, 4410);
        const ticks = SinkTestHelpers.nonSeekTicksAfter(rig, before);
        expect(ticks.length).toBeGreaterThan(0);
        expect(ticks[0]).toBeGreaterThanOrEqual(200000);
        expect(ticks[0]).toBeLessThanOrEqual(200000 + 4410);
    });

    it('play before the fade report arrives resumes from the last reported position', () => {
        const rig = SinkTestHelpers.setup(441000, true);
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        SinkTestHelpers.play(rig, 22016);
        rig.handler.handleMessage({ cmd: 'alphasynth.pause' });
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });

        const seeks = rig.output
            .ofType('alphasynth.positionUpdate')
            .filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.positionUpdate' && m.isSeek);
        const last = seeks[seeks.length - 1];
        expect(last.cmd === 'alphasynth.positionUpdate' ? last.currentTick : -1).toBe(22016);
        rig.output.drain();
        expect(rig.sink.heldFrames).toBeGreaterThan(0);
    });
});

describe('SynthWorkerHandler on ISynthAudioSink — mixer reset', () => {
    it('[PAR-106] resetChannelStates clears mute without killing the sounding voice', () => {
        // alphaTab TinySoundFont.resetChannelStates: clears mute/solo/transposition only.
        const rig = SinkTestHelpers.setup(441000, false);
        rig.handler.handleMessage({ cmd: 'alphasynth.setMute', channel: 0, muted: true });
        rig.handler.handleMessage({ cmd: 'alphasynth.play' });
        const buf = new Float32Array(4096 * 2);
        for (let i = 0; i < 8; i++) {
            rig.output.drain();
            rig.sink.consume(4096, buf);
        }
        expect(AuditRender.peak(buf)).toBe(0);
        const flushes = rig.sink.flushFades.length;
        const voices = rig.handler.activeVoiceCount;
        expect(voices).toBeGreaterThan(0);

        rig.handler.handleMessage({ cmd: 'alphasynth.resetChannelStates' });
        expect(rig.handler.activeVoiceCount).toBe(voices);
        expect(rig.sink.flushFades.length).toBe(flushes);
        // Audio rendered after the reset (behind the buffered muted audio) is audible.
        let loudest = 0;
        for (let i = 0; i < 8; i++) {
            rig.output.drain();
            rig.sink.consume(4096, buf);
            loudest = Math.max(loudest, AuditRender.peak(buf));
        }
        expect(loudest).toBeGreaterThan(0.01);
    });
});
