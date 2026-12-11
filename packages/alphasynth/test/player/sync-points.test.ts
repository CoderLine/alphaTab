import type { BackingTrackSyncPoint } from '@coderline/alphasynth/player/BackingTrackSyncPoint';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiEvent, MidiFile } from '@coderline/alphasynth/player/MidiTypes';
import { SyncPointMath } from '@coderline/alphasynth/player/SyncPointMath';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TransportAction } from '@coderline/alphasynth/player/TransportAction';
import { AuditRender } from 'test/test-helpers/AuditRender';
import { HostedHandlerOutput } from 'test/test-helpers/HostedHandlerOutput';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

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

    it('returns 0 when no MIDI has been loaded', () => {
        const seq = new MidiSequencer();
        expect(seq.syncTimeToTick(500)).toBe(0);
    });
});

// ─── Synthesized handler ────────────────────────────────────────────

describe('SynthWorkerHandler — updateSyncPoints in synthesized playback', () => {
    it('updateSyncPoints does not emit a positionUpdate', () => {
        // synthesized playback follows the sheet timing; sync points only map a media's time
        const handler = new SynthWorkerHandler();
        const output = new HostedHandlerOutput(handler);
        const sink = ScriptedAudioSink.forMilliseconds(1000, 44_100);
        handler.init(sink, 44_100, output);
        sink.attach(handler, output);
        output.send({
            cmd: 'alphasynth.loadMidi',
            events: [],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44_100,
            durationTicks: 441_000
        });
        output.clear();
        output.send({
            cmd: 'alphasynth.updateSyncPoints',
            syncPoints: [SyncPointsTestHelpers.makePoint(0, 0, 0)]
        });
        expect(output.ofType('alphasynth.positionUpdate').length).toBe(0);
    });
});

/**
 * A handler on its own transport with half-tempo sync points: the song second `t` is heard at
 * media second `2 t`. The song: one note at song second 1 (tick 44100, 1 tick = 1 sample at
 * 44.1 kHz), 10 s long.
 *
 * @internal
 */
class SyncTransportRig implements SynthWorkerOutput {
    public readonly handler: SynthWorkerHandler = new SynthWorkerHandler();
    public readonly sink: ScriptedAudioSink = new ScriptedAudioSink(4096, 0, false);
    public readonly messages: Array<AlphaSynthWorkerMessage> = [];
    /** The first output frame louder than -80 dB; -1 before. */
    public onsetFrame: number = -1;
    public frames: number = 0;
    private readonly _tasks: Array<() => void> = [];
    private readonly _block: Float32Array = new Float32Array(128 * 2);

    public constructor(withSyncPoints: boolean) {
        this.handler.init(this.sink, 44100, this);
        this.sink.attach(this.handler, this);
        this.send({ cmd: 'alphasynth.loadBank', buffer: AuditRender.buildBank({ loopStart: 100, loopEnd: 1900 }) });
        this.send({
            cmd: 'alphasynth.loadMidi',
            events: [{ ticks: 44100, type: 'noteOn', channel: 0, key: 60, velocity: 100 }],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 441000
        });
        if (withSyncPoints) {
            this.send({
                cmd: 'alphasynth.updateSyncPoints',
                syncPoints: [
                    SyncPointsTestHelpers.makePoint(0, 0, 0, 60, 30),
                    SyncPointsTestHelpers.makePoint(20000, 10000, 441000, 60, 30)
                ]
            });
        }
    }

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.messages.push(msg);
    }

    public scheduleMicrotask(callback: () => void): void {
        this._tasks.push(callback);
    }

    public scheduleTimeout(callback: () => void): void {
        this._tasks.push(callback);
    }

    public send(msg: AlphaSynthWorkerMessage): void {
        this.handler.handleMessage(msg);
        this.runAll();
    }

    public runAll(): void {
        let guard = 0;
        while (this._tasks.length > 0 && guard < 100000) {
            this._tasks.shift()!();
            guard++;
        }
    }

    /** Plays `frames` output frames, 128 at a time. */
    public play(frames: number): void {
        for (let done = 0; done < frames; done += 128) {
            this.runAll();
            this.sink.consume(128, this._block);
            for (let i = 0; i < 128 && this.onsetFrame < 0; i++) {
                if (Math.abs(this._block[i * 2]) > 1e-4) {
                    this.onsetFrame = this.frames + i;
                }
            }
            this.frames += 128;
            this.runAll();
        }
    }

    /** The sample of the last `played` report of the song. */
    public lastPlayedSample(): number {
        let sample = -1;
        for (const m of this.messages) {
            if (m.cmd === 'alphasynth.played') {
                sample = m.sample;
            }
        }
        return sample;
    }
}

describe('SynthWorkerHandler — own transport along the sync points', () => {
    it('the note at song second 1 is heard at media second 2', () => {
        const rig = new SyncTransportRig(true);
        rig.send({ cmd: 'alphasynth.transport', action: TransportAction.Play, tick: 0, generation: 1 });
        rig.play(3 * 44100);
        // 2 s at 44.1 kHz, within the render block the note-on falls into
        expect(rig.onsetFrame).toBeGreaterThanOrEqual(88200 - 128);
        expect(rig.onsetFrame).toBeLessThanOrEqual(88200 + 128);
        // the reports count samples of the media's time axis: 3 s played, reported every 50 ms
        expect(rig.lastPlayedSample()).toBeGreaterThan(3 * 44100 - 2205 - 4096);
        expect(rig.lastPlayedSample()).toBeLessThanOrEqual(3 * 44100);
    });

    it('without sync points the note is heard at song second 1', () => {
        const rig = new SyncTransportRig(false);
        rig.send({ cmd: 'alphasynth.transport', action: TransportAction.Play, tick: 0, generation: 1 });
        rig.play(2 * 44100);
        expect(rig.onsetFrame).toBeGreaterThanOrEqual(44100 - 128);
        expect(rig.onsetFrame).toBeLessThanOrEqual(44100 + 128);
    });

    it('a seek lands on the media time of its tick', () => {
        const rig = new SyncTransportRig(true);
        // tick 22050 is song second 0.5, media second 1: the note is heard 1 s later
        rig.send({ cmd: 'alphasynth.transport', action: TransportAction.Seek, tick: 22050, generation: 1 });
        rig.send({ cmd: 'alphasynth.transport', action: TransportAction.Play, tick: 0, generation: 2 });
        rig.play(2 * 44100);
        expect(rig.onsetFrame).toBeGreaterThanOrEqual(44100 - 128);
        expect(rig.onsetFrame).toBeLessThanOrEqual(44100 + 128);
        expect(rig.lastPlayedSample()).toBeGreaterThan(44100 + 2 * 44100 - 2205 - 4096);
        expect(rig.lastPlayedSample()).toBeLessThanOrEqual(3 * 44100);
    });
});
