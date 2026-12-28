import type { BackingTrackSyncPoint } from '@coderline/alphasynth/player/BackingTrackSyncPoint';

/**
 * Piecewise-linear interpolation between {@link BackingTrackSyncPoint} anchors
 * mapping external-media "sync" time to synth MIDI time and back.
 *
 * When a host supplies sync points (e.g. recorded beat anchors against a
 * drifting-tempo backing track), this class provides the math to convert an
 * external-clock timestamp to the synth's song-time so the MIDI cursor
 * stays aligned even when the backing track's tempo diverges from the
 * MIDI's click. With no sync points installed the mapping is identity, and
 * that zero-anchor case is preserved here as a fast path.
 *
 * The math follows alphaTab's {@code MidiFileSequencer} sync-point functions
 * (`mainTimePositionFromBackingTrack` / `mainTimePositionToBackingTrack`):
 * linearly interpolate between adjacent sync points; the tail interval past
 * the last sync point runs between the last point and the end-of-track
 * boundaries `(syncEndMs, synthEndMs)`. For positions before the first sync
 * point we extrapolate from `(0, 0)` linearly to the first point so the
 * result is continuous at the origin — alphaTab treats the first sync point
 * as the start; we make that implicit to avoid surprises when the host forgets
 * to supply an explicit `(0, 0)` anchor.
 *
 * All methods are pure — no hidden state. The caller supplies the sync-point
 * array (assumed sorted by `syncTime` and `synthTime`, ascending) and the
 * end-of-track boundaries.
 *
 * @internal
 */
export class SyncPointMath {
    /**
     * Converts an external-media sync-time (ms) to the synthesizer's
     * song-time (ms) via piecewise-linear interpolation across `syncPoints`.
     *
     * - Empty `syncPoints`: identity mapping (`syncTimeMs` returned unchanged).
     * - Before the first sync point: linearly interpolate from `(0, 0)` to
     *   the first point.
     * - Between adjacent sync points: linearly interpolate between their
     *   `(syncTime, synthTime)` pairs.
     * - Past the last sync point: linearly interpolate to the tail boundary
     *   `(syncEndMs, synthEndMs)`. When `syncEndMs` is 0 or matches the last
     *   sync point's `syncTime` (no tail known) the last segment's slope is
     *   extrapolated instead.
     *
     * Negative inputs are clamped to 0.
     */
    static syncTimeToSynthTimeMs(
        syncPoints: Array<BackingTrackSyncPoint>,
        syncTimeMs: number,
        synthEndMs: number,
        syncEndMs: number
    ): number {
        if (syncPoints.length === 0) {
            return syncTimeMs < 0 ? 0 : syncTimeMs;
        }
        const t = syncTimeMs < 0 ? 0 : syncTimeMs;

        // Before the first sync point: interpolate from (0, 0).
        if (t < syncPoints[0].syncTime) {
            const first = syncPoints[0];
            if (first.syncTime <= 0) {
                return first.synthTime;
            }
            return (t / first.syncTime) * first.synthTime;
        }

        // Find the segment whose left endpoint brackets `t`.
        let i = 0;
        while (i + 1 < syncPoints.length && syncPoints[i + 1].syncTime <= t) {
            i++;
        }
        const current = syncPoints[i];

        if (i + 1 < syncPoints.length) {
            const next = syncPoints[i + 1];
            const segSync = next.syncTime - current.syncTime;
            if (segSync <= 0) {
                return current.synthTime;
            }
            const rel = (t - current.syncTime) / segSync;
            return current.synthTime + rel * (next.synthTime - current.synthTime);
        }

        // Tail interval — past the last sync point.
        const haveTail = syncEndMs > current.syncTime && synthEndMs > current.synthTime;
        if (haveTail) {
            const rel = (t - current.syncTime) / (syncEndMs - current.syncTime);
            return current.synthTime + rel * (synthEndMs - current.synthTime);
        }

        // Fallback: extrapolate the last segment's slope (or (0,0) → last
        // point if only one sync point exists).
        if (syncPoints.length >= 2) {
            const prev = syncPoints[syncPoints.length - 2];
            const segSync = current.syncTime - prev.syncTime;
            if (segSync <= 0) {
                return current.synthTime;
            }
            const segSlope = (current.synthTime - prev.synthTime) / segSync;
            return current.synthTime + (t - current.syncTime) * segSlope;
        }
        // Single sync point, no tail: extrapolate (0,0) → (current.syncTime, current.synthTime).
        if (current.syncTime <= 0) {
            return current.synthTime;
        }
        const slope = current.synthTime / current.syncTime;
        return current.synthTime + (t - current.syncTime) * slope;
    }

    /**
     * Inverse of {@link syncTimeToSynthTimeMs}: synth song-time (ms) →
     * external-media sync-time (ms). Same piecewise-linear scheme, indexed on
     * the `synthTime` axis.
     */
    static synthTimeToSyncTimeMs(
        syncPoints: Array<BackingTrackSyncPoint>,
        synthTimeMs: number,
        synthEndMs: number,
        syncEndMs: number
    ): number {
        if (syncPoints.length === 0) {
            return synthTimeMs < 0 ? 0 : synthTimeMs;
        }
        const s = synthTimeMs < 0 ? 0 : synthTimeMs;

        if (s < syncPoints[0].synthTime) {
            const first = syncPoints[0];
            if (first.synthTime <= 0) {
                return first.syncTime;
            }
            return (s / first.synthTime) * first.syncTime;
        }

        let i = 0;
        while (i + 1 < syncPoints.length && syncPoints[i + 1].synthTime <= s) {
            i++;
        }
        const current = syncPoints[i];

        if (i + 1 < syncPoints.length) {
            const next = syncPoints[i + 1];
            const segSynth = next.synthTime - current.synthTime;
            if (segSynth <= 0) {
                return current.syncTime;
            }
            const rel = (s - current.synthTime) / segSynth;
            return current.syncTime + rel * (next.syncTime - current.syncTime);
        }

        const haveTail = syncEndMs > current.syncTime && synthEndMs > current.synthTime;
        if (haveTail) {
            const rel = (s - current.synthTime) / (synthEndMs - current.synthTime);
            return current.syncTime + rel * (syncEndMs - current.syncTime);
        }

        if (syncPoints.length >= 2) {
            const prev = syncPoints[syncPoints.length - 2];
            const segSynth = current.synthTime - prev.synthTime;
            if (segSynth <= 0) {
                return current.syncTime;
            }
            const segSlope = (current.syncTime - prev.syncTime) / segSynth;
            return current.syncTime + (s - current.synthTime) * segSlope;
        }
        if (current.synthTime <= 0) {
            return current.syncTime;
        }
        const slope = current.syncTime / current.synthTime;
        return current.syncTime + (s - current.synthTime) * slope;
    }
}
