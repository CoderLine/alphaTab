import type { BackingTrackSyncPoint } from '@coderline/alphasynth/player/BackingTrackSyncPoint';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiEvent, MidiFile } from '@coderline/alphasynth/player/MidiTypes';
import { SyncPointMath } from '@coderline/alphasynth/player/SyncPointMath';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { PositionUpdates } from 'test/test-helpers/PositionUpdates';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * Named implementation of {@link SynthWorkerOutput} for tests. The interface
 * is not `@record`-annotated, so object literals satisfying it have no
 * lowering target for C#/Kotlin transpilation — every test needs a class.
 *
 * @internal
 */
class SyncPointsMockOutput implements SynthWorkerOutput {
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
    ofType(cmd: string): Array<AlphaSynthWorkerMessage> {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd);
    }
    clear(): void {
        this.messages.splice(0, this.messages.length);
    }
}

/**
 * Handler and output wired up by the `setup` helpers.
 * @record
 * @internal
 */
interface SyncPointsSetup {
    handler: SynthWorkerHandler;
    output: SyncPointsMockOutput;
}

/**
 * BackingTrackSyncPoint interpolation.
 *
 * Unit tests below follow CLAUDE.md's independent-formula rule: expected
 * values are either
 *   (a) derived by re-typing the piecewise-linear formula in the test body
 *       using different variable names than `SyncPointMath` uses internally,
 *       or
 *   (b) hard-coded from a pen-and-paper computation.
 * Tests were verified to FAIL when `SyncPointMath.syncTimeToSynthTimeMs`
 * was stubbed to identity mapping, so they actually catch a regression to
 * the unmapped identity behaviour.
 */

/**
 * Static helpers for the sync-point tests. Top-level functions are not
 * transpilable to C#/Kotlin; statics on a class lower cleanly.
 *
 * @internal
 */
class SyncPointsTestHelpers {
    static makePoint(
        syncTime: number,
        synthTime: number,
        synthTick: number = 0,
        synthBpm: number = 120,
        syncBpm: number = 120
    ): BackingTrackSyncPoint {
        return {
            synthTick,
            synthTime,
            synthBpm,
            syncTime,
            syncBpm,
            masterBarIndex: 0,
            masterBarOccurence: 0
        };
    }

    static makeMidi(events: Array<MidiEvent>, durationTicks: number): MidiFile {
        return {
            format: 0,
            ticksPerBeat: 44_100, // 1 tick ≈ 1 sample at 44.1 kHz with tempo 1_000_000 µs/beat
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            events,
            durationTicks,
            portCount: 1
        };
    }
}

describe('SyncPointMath — piecewise-linear interpolation', () => {
    it('empty sync-point list is identity both directions', () => {
        expect(SyncPointMath.syncTimeToSynthTimeMs([], 0, 10_000, 10_000)).toBe(0);
        expect(SyncPointMath.syncTimeToSynthTimeMs([], 2500, 10_000, 10_000)).toBe(2500);
        expect(SyncPointMath.synthTimeToSyncTimeMs([], 2500, 10_000, 10_000)).toBe(2500);
        expect(SyncPointMath.syncTimeToSynthTimeMs([], -100, 10_000, 10_000)).toBe(0);
    });

    it('interior of a two-point segment scales linearly', () => {
        // Sync point A at (sync=1000, synth=2000). Sync point B at (sync=3000,
        // synth=5000). Segment slope syncToSynth = (5000-2000)/(3000-1000) = 1.5.
        // At sync=1500 (quarter into the segment), synth should be 2000 + 0.25*3000
        // = 2750. Recompute here with fresh variable names to guard against
        // coordinated refactors.
        const pts: Array<BackingTrackSyncPoint> = [
            SyncPointsTestHelpers.makePoint(1000, 2000),
            SyncPointsTestHelpers.makePoint(3000, 5000)
        ];
        const atSync = 1500;
        const relative = (atSync - pts[0].syncTime) / (pts[1].syncTime - pts[0].syncTime);
        const expected = pts[0].synthTime + relative * (pts[1].synthTime - pts[0].synthTime);
        expect(expected).toBeCloseTo(2750, 6); // independent hand-calc anchor
        expect(SyncPointMath.syncTimeToSynthTimeMs(pts, atSync, 6000, 4000)).toBeCloseTo(expected, 6);
        // Endpoints exactly on the anchors:
        expect(SyncPointMath.syncTimeToSynthTimeMs(pts, 1000, 6000, 4000)).toBeCloseTo(2000, 6);
        expect(SyncPointMath.syncTimeToSynthTimeMs(pts, 3000, 6000, 4000)).toBeCloseTo(5000, 6);
    });

    it('before the first sync point: linear from (0,0)', () => {
        const pts: Array<BackingTrackSyncPoint> = [SyncPointsTestHelpers.makePoint(1000, 2000)];
        // At sync=500 (half way from origin to the first point): synth = 1000.
        expect(SyncPointMath.syncTimeToSynthTimeMs(pts, 500, 4000, 2000)).toBeCloseTo(1000, 6);
        // Pen-and-paper: 0 → 0 exactly.
        expect(SyncPointMath.syncTimeToSynthTimeMs(pts, 0, 4000, 2000)).toBeCloseTo(0, 6);
    });

    it('tail interval uses (syncEnd, synthEnd) as boundary', () => {
        // Single point at (sync=1000, synth=2000), backing ends at 2000 ms,
        // synth ends at 4000 ms. Tail slope = (4000-2000)/(2000-1000) = 2.
        // At sync=1500 (half the tail), synth = 2000 + 0.5 * 2000 = 3000.
        const pts: Array<BackingTrackSyncPoint> = [SyncPointsTestHelpers.makePoint(1000, 2000)];
        const tailRelative = (1500 - pts[0].syncTime) / (2000 - pts[0].syncTime);
        const tailExpected = pts[0].synthTime + tailRelative * (4000 - pts[0].synthTime);
        expect(tailExpected).toBe(3000);
        expect(SyncPointMath.syncTimeToSynthTimeMs(pts, 1500, 4000, 2000)).toBeCloseTo(3000, 6);
        // Endpoint of the tail:
        expect(SyncPointMath.syncTimeToSynthTimeMs(pts, 2000, 4000, 2000)).toBeCloseTo(4000, 6);
    });

    it('past the tail with no backing-track duration: extrapolates last segment slope', () => {
        // Last segment slope = (4000 - 1000) / (2000 - 500) = 2 synth-ms per sync-ms.
        // At sync=2500 (500 ms past the last anchor), synth = 4000 + 500 * 2 = 5000.
        const pts: Array<BackingTrackSyncPoint> = [
            SyncPointsTestHelpers.makePoint(500, 1000),
            SyncPointsTestHelpers.makePoint(2000, 4000)
        ];
        const slope = (pts[1].synthTime - pts[0].synthTime) / (pts[1].syncTime - pts[0].syncTime);
        const expected = pts[1].synthTime + (2500 - pts[1].syncTime) * slope;
        expect(expected).toBe(5000);
        // backingTrackDurationMs = 0 → no tail boundary known, extrapolate.
        expect(SyncPointMath.syncTimeToSynthTimeMs(pts, 2500, 0, 0)).toBeCloseTo(5000, 6);
    });

    it('three-point table: round-trip synth→sync→synth matches', () => {
        const pts: Array<BackingTrackSyncPoint> = [
            SyncPointsTestHelpers.makePoint(500, 1000),
            SyncPointsTestHelpers.makePoint(2000, 2500),
            SyncPointsTestHelpers.makePoint(5000, 8000)
        ];
        const synthEnd = 12_000;
        const syncEnd = 8000;
        for (const s of [0, 250, 1000, 1750, 2500, 5000, 6000, 10_000]) {
            const sync = SyncPointMath.synthTimeToSyncTimeMs(pts, s, synthEnd, syncEnd);
            const back = SyncPointMath.syncTimeToSynthTimeMs(pts, sync, synthEnd, syncEnd);
            expect(back).toBeCloseTo(s, 4);
        }
    });

    it('defensive sort: SyncPointMath does not assume order (MidiSequencer sorts)', () => {
        const sequencer = new MidiSequencer();
        const midiFile: MidiFile = SyncPointsTestHelpers.makeMidi(
            [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }],
            441_000
        );
        sequencer.load(midiFile, 44_100);
        // Pass in reversed order — sequencer should sort on installation.
        sequencer.setSyncPoints([
            SyncPointsTestHelpers.makePoint(3000, 5000, 1000),
            SyncPointsTestHelpers.makePoint(1000, 2000, 500)
        ]);
        expect(sequencer.syncPoints[0].synthTick).toBe(500);
        expect(sequencer.syncPoints[1].synthTick).toBe(1000);
    });
});

// ─── Sequencer integration ──────────────────────────────────────────

describe('MidiSequencer — syncTimeToTick with sync points installed', () => {
    it('no sync points → identity mapping (regression guard)', () => {
        const sequencer = new MidiSequencer();
        sequencer.load(SyncPointsTestHelpers.makeMidi([], 441_000), 44_100);
        // 100 ms @ 44.1 kHz = 4410 samples = 4410 ticks (1 tick ≈ 1 sample).
        expect(sequencer.syncTimeToSynthTimeMs(100)).toBe(100);
        expect(sequencer.syncTimeToTick(100)).toBeGreaterThanOrEqual(4408);
        expect(sequencer.syncTimeToTick(100)).toBeLessThanOrEqual(4412);
    });

    it('syncTimeToTick scales via sync points', () => {
        // Sync anchors: (sync=0 ms, synth=0 ms) and (sync=2000 ms, synth=4000 ms).
        // At sync=1000 ms, synth should be 2000 ms → tick ≈ 88200.
        const sequencer = new MidiSequencer();
        sequencer.load(SyncPointsTestHelpers.makeMidi([], 441_000), 44_100);
        sequencer.setSyncPoints([
            SyncPointsTestHelpers.makePoint(0, 0, 0),
            SyncPointsTestHelpers.makePoint(2000, 4000, 88_200)
        ]);
        sequencer.setBackingTrackDurationMs(2000);

        expect(sequencer.syncTimeToSynthTimeMs(1000)).toBeCloseTo(2000, 6);
        const tick = sequencer.syncTimeToTick(1000);
        expect(tick).toBeGreaterThanOrEqual(88_198);
        expect(tick).toBeLessThanOrEqual(88_202);
    });

    it('clearing sync points (empty array) restores identity', () => {
        const sequencer = new MidiSequencer();
        sequencer.load(SyncPointsTestHelpers.makeMidi([], 441_000), 44_100);
        sequencer.setSyncPoints([
            SyncPointsTestHelpers.makePoint(0, 0, 0),
            SyncPointsTestHelpers.makePoint(2000, 4000, 88_200)
        ]);
        sequencer.setSyncPoints([]);
        expect(sequencer.syncTimeToSynthTimeMs(100)).toBe(100);
    });
});

// ─── End-to-end worker handler integration ──────────────────────────

describe('SynthWorkerHandler — updateSyncPoints via protocol', () => {
    const SampleRate = 44_100;

    function setup(events: Array<MidiEvent>, durationTicks: number): SyncPointsSetup {
        const handler = new SynthWorkerHandler();
        const output = new SyncPointsMockOutput();
        const sink = ScriptedAudioSink.forMilliseconds(1000, SampleRate);
        handler.init(sink, SampleRate, output);
        sink.attach(handler, output);
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44_100,
            durationTicks
        });
        output.clear();
        return { handler, output };
    }

    it('sync-point 2x map: externalTimeUpdate(500ms) reports synth time 1000ms', () => {
        // Two anchors: audio plays at 2x, so synth-time = 2 x sync-time.
        const result1 = setup([{ ticks: 44_100, type: 'controlChange', channel: 0, cc: 7, value: 64 }], 441_000);
        const handler = result1.handler;
        const output = result1.output;
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackMode', mode: 1 });
        handler.handleMessage({ cmd: 'alphasynth.setBackingTrackDuration', durationMs: 5000 });
        handler.handleMessage({
            cmd: 'alphasynth.updateSyncPoints',
            syncPoints: [
                SyncPointsTestHelpers.makePoint(0, 0, 0),
                SyncPointsTestHelpers.makePoint(5000, 10_000, 441_000)
            ]
        });
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.clear();

        // 500 ms of audio → 1000 ms of song-time → tick ≈ 44_100 (1 tick/sample).
        handler.handleMessage({ cmd: 'alphasynth.externalTimeUpdate', timeMs: 500 });

        const positionUpdates = output.ofType('alphasynth.positionUpdate');
        expect(positionUpdates.length).toBe(1);
        const p = positionUpdates[0];
        if (p.cmd === 'alphasynth.positionUpdate') {
            expect(p.currentTime).toBeCloseTo(1000, 3);
            expect(p.currentTick).toBeGreaterThanOrEqual(44_098);
            expect(p.currentTick).toBeLessThanOrEqual(44_102);
            // 500 ms sync-delta is > 100 ms threshold → scrub, not advance.
            expect(p.isSeek).toBe(true);
        }
    });

    it('sync-point 2x map: small forward sync delta advances sequencer by scaled synth delta', () => {
        const result2 = setup([{ ticks: 44_100, type: 'controlChange', channel: 0, cc: 7, value: 64 }], 441_000);
        const handler = result2.handler;
        const output = result2.output;
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackMode', mode: 1 });
        handler.handleMessage({ cmd: 'alphasynth.setBackingTrackDuration', durationMs: 5000 });
        handler.handleMessage({
            cmd: 'alphasynth.updateSyncPoints',
            syncPoints: [
                SyncPointsTestHelpers.makePoint(0, 0, 0),
                SyncPointsTestHelpers.makePoint(5000, 10_000, 441_000)
            ]
        });
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.clear();

        // 40 ms sync delta → 80 ms synth delta → ~3528 song-samples advanced.
        handler.handleMessage({ cmd: 'alphasynth.externalTimeUpdate', timeMs: 40 });
        const positionUpdates = output.ofType('alphasynth.positionUpdate');
        expect(positionUpdates.length).toBe(1);
        const p = positionUpdates[0];
        if (p.cmd === 'alphasynth.positionUpdate') {
            expect(p.currentTime).toBeCloseTo(80, 3);
            expect(p.isSeek).toBe(false);
            // 80 ms at 44.1 kHz = 3528 samples ≈ 3528 ticks.
            expect(p.currentTick).toBeGreaterThanOrEqual(3525);
            expect(p.currentTick).toBeLessThanOrEqual(3531);
        }
    });

    it('empty sync-point update restores identity', () => {
        const result3 = setup([], 441_000);
        const handler = result3.handler;
        const output = result3.output;
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackMode', mode: 1 });
        handler.handleMessage({
            cmd: 'alphasynth.updateSyncPoints',
            syncPoints: [
                SyncPointsTestHelpers.makePoint(0, 0, 0),
                SyncPointsTestHelpers.makePoint(5000, 10_000, 441_000)
            ]
        });
        handler.handleMessage({ cmd: 'alphasynth.updateSyncPoints', syncPoints: [] });
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.externalTimeUpdate', timeMs: 50 });
        const p = output.ofType('alphasynth.positionUpdate')[0];
        if (p.cmd === 'alphasynth.positionUpdate') {
            // Identity: currentTime === timeMs.
            expect(p.currentTime).toBeCloseTo(50, 3);
        }
    });
});

// ─── playbackSpeed with sync points (alphaTab parity) ──────────────

describe('SynthWorkerHandler — playbackSpeed interaction with external mode', () => {
    const SampleRate = 44_100;

    function setup(durationTicks: number): SyncPointsSetup {
        const handler = new SynthWorkerHandler();
        const output = new SyncPointsMockOutput();
        const sink = ScriptedAudioSink.forMilliseconds(1000, SampleRate);
        handler.init(sink, SampleRate, output);
        sink.attach(handler, output);
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: [],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44_100,
            durationTicks
        });
        output.clear();
        return { handler, output };
    }

    it('speed=2 in external mode: reported currentTime = synthTime / speed (alphaTab convention)', () => {
        // User-domain time = wall-clock-equivalent. When backing track plays
        // at 2× rate, 500 ms of wall-clock = 1000 ms of backing-track time =
        // 1000 ms of song time (identity sync). Reported currentTime must be
        // 500 ms so the UI sees wall-clock-equivalent progress.
        const result4 = setup(441_000);
        const handler = result4.handler;
        const output = result4.output;
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 2.0 });
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackMode', mode: 1 });
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.clear();

        handler.handleMessage({ cmd: 'alphasynth.externalTimeUpdate', timeMs: 1000 });
        const positionUpdates = output.ofType('alphasynth.positionUpdate');
        expect(positionUpdates.length).toBeGreaterThan(0);
        const p = positionUpdates[positionUpdates.length - 1];
        if (p.cmd === 'alphasynth.positionUpdate') {
            // synthTime = 1000 ms (identity), reported = 1000 / 2 = 500 ms.
            expect(p.currentTime).toBeCloseTo(500, 3);
            // True song tick advances to tick 44_100 (1000 ms at 1 tick/sample mapping).
            expect(p.currentTick).toBeGreaterThanOrEqual(44_098);
            expect(p.currentTick).toBeLessThanOrEqual(44_102);
        }
    });

    it('speed=2 in external mode: scrub threshold scales with speed', () => {
        // At speed=2, sync-deltas tick up twice as fast as wall-clock. A
        // 150 ms syncDelta corresponds to 75 ms wall-clock — NOT a scrub.
        // Threshold is `externalAdvanceThresholdMs * speed` = 200 ms at 2×.
        const result5 = setup(441_000);
        const handler = result5.handler;
        const output = result5.output;
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 2.0 });
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackMode', mode: 1 });
        handler.handleMessage({ cmd: 'alphasynth.play' });
        output.clear();

        // 150 ms sync-delta: 75 ms wall-clock — continuous playback, NOT scrub.
        handler.handleMessage({ cmd: 'alphasynth.externalTimeUpdate', timeMs: 150 });
        const lastPos150 = PositionUpdates.collect(output.ofType('alphasynth.positionUpdate')).pop()!;
        expect(lastPos150.isSeek).toBe(false);

        output.clear();
        // 400 ms sync-delta from 150: 250 ms wall-clock — exceeds 100 ms scrub
        // threshold, triggers scrub path with CC replay.
        handler.handleMessage({ cmd: 'alphasynth.externalTimeUpdate', timeMs: 550 });
        const lastPos550 = PositionUpdates.collect(output.ofType('alphasynth.positionUpdate')).pop()!;
        expect(lastPos550.isSeek).toBe(true);
    });

    it('speed change while in external mode re-emits position + rescales endTime', () => {
        const result6 = setup(441_000);
        const handler = result6.handler;
        const output = result6.output;
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackMode', mode: 1 });
        handler.handleMessage({ cmd: 'alphasynth.play' });
        handler.handleMessage({ cmd: 'alphasynth.externalTimeUpdate', timeMs: 1000 });
        output.clear();

        // 441_000 samples / 44_100 Hz = 10_000 ms at speed=1. At speed=2,
        // reported endTime should halve (alphaTab convention).
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 2.0 });
        const positionUpdates = PositionUpdates.collect(output.ofType('alphasynth.positionUpdate'));
        expect(positionUpdates.length).toBe(1);
        const p = positionUpdates[0];
        // Current external time was 1000 ms, synth 1000 ms (identity), reported = 500 ms.
        expect(p.currentTime).toBeCloseTo(500, 3);
        expect(p.endTime).toBeCloseTo(5000, 3);
    });

    it('sequencer speed restored on exit from external mode', () => {
        // Regression guard: user sets speed=2 in Synthesized mode, switches
        // to external (sequencer locked to 1.0), then switches back —
        // sequencer's internal speed must match the handler's stored value.
        const handler = new SynthWorkerHandler();
        const output = new SyncPointsMockOutput();
        const sink = ScriptedAudioSink.forMilliseconds(1000, SampleRate);
        handler.init(sink, SampleRate, output);
        sink.attach(handler, output);
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: [],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44_100,
            durationTicks: 441_000
        });

        handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 2.0 });
        expect(handler.playbackSpeed).toBe(2.0);
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackMode', mode: 1 });
        // Sequencer itself must be at 1.0 in external mode (assert via public
        // getter so external-time advance is unambiguous).
        expect(handler.sequencerPlaybackSpeed).toBe(1.0);
        // Handler still sees 2.0 — user's request preserved across the mode flip.
        expect(handler.playbackSpeed).toBe(2.0);

        handler.handleMessage({ cmd: 'alphasynth.setPlaybackMode', mode: 0 });
        // Sequencer restored to user's last-requested speed.
        expect(handler.sequencerPlaybackSpeed).toBe(2.0);
    });
});

// ─── updateSyncPoints mid-playback re-emit ─────────────────────────

describe('SynthWorkerHandler — updateSyncPoints re-emits positionUpdate in external mode', () => {
    const SampleRate = 44_100;

    function setup(): SyncPointsSetup {
        const handler = new SynthWorkerHandler();
        const output = new SyncPointsMockOutput();
        const sink = ScriptedAudioSink.forMilliseconds(1000, SampleRate);
        handler.init(sink, SampleRate, output);
        sink.attach(handler, output);
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: [],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44_100,
            durationTicks: 441_000
        });
        return { handler, output };
    }

    it('in external mode: updateSyncPoints re-emits positionUpdate with the re-mapped time', () => {
        // alphaTab parity: `BackingTrackPlayer.updateSyncPoints` does
        // `this.tickPosition = this.tickPosition;` which emits a fresh
        // positionUpdate through the new anchors. UIs editing sync points
        // mid-playback rely on that for instant feedback.
        const result7 = setup();
        const handler = result7.handler;
        const output = result7.output;
        handler.handleMessage({ cmd: 'alphasynth.setPlaybackMode', mode: 1 });
        handler.handleMessage({ cmd: 'alphasynth.externalTimeUpdate', timeMs: 1000 });
        output.clear();

        // Install a 2× sync map. At sync=1000, synth should be 2000 now.
        handler.handleMessage({
            cmd: 'alphasynth.updateSyncPoints',
            syncPoints: [
                {
                    synthTick: 0,
                    synthTime: 0,
                    synthBpm: 120,
                    syncTime: 0,
                    syncBpm: 120,
                    masterBarIndex: 0,
                    masterBarOccurence: 0
                },
                {
                    synthTick: 441_000,
                    synthTime: 20_000,
                    synthBpm: 120,
                    syncTime: 10_000,
                    syncBpm: 120,
                    masterBarIndex: 0,
                    masterBarOccurence: 0
                }
            ]
        });

        const positionUpdates = PositionUpdates.collect(output.ofType('alphasynth.positionUpdate'));
        expect(positionUpdates.length).toBe(1);
        // synth = 2 × sync = 2000 ms, speed=1 → reported = 2000 ms.
        expect(positionUpdates[0].currentTime).toBeCloseTo(2000, 3);
        expect(positionUpdates[0].isSeek).toBe(true);
    });

    it('in Synthesized mode: updateSyncPoints does NOT emit positionUpdate', () => {
        // Sync points are only consumed in external mode; installing them
        // while synthesized shouldn't surface a position update.
        const result8 = setup();
        const handler = result8.handler;
        const output = result8.output;
        output.clear();
        handler.handleMessage({
            cmd: 'alphasynth.updateSyncPoints',
            syncPoints: [
                {
                    synthTick: 0,
                    synthTime: 0,
                    synthBpm: 120,
                    syncTime: 0,
                    syncBpm: 120,
                    masterBarIndex: 0,
                    masterBarOccurence: 0
                }
            ]
        });
        const positionUpdates = output.ofType('alphasynth.positionUpdate');
        expect(positionUpdates.length).toBe(0);
    });
});
