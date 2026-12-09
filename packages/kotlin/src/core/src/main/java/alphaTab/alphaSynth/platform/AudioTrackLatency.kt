package alphaTab.alphaSynth.platform

import kotlin.math.max
import kotlin.math.min

/** The latency arithmetic of the Android `AudioTrack` output (`AudioTrackSynthOutput`). */
internal object AudioTrackLatency {
    /**
     * Frames pulled from the sink that the device has not presented at [nowNanos]: [framesRead]
     * minus the presented frames extrapolated from a timestamp ([presentedFrames] at
     * [presentedNanos], both from `AudioTrack.getTimestamp`) at [sampleRate]; at least 0.
     */
    public fun pendingFrames(
        framesRead: Long,
        presentedFrames: Long,
        presentedNanos: Long,
        nowNanos: Long,
        sampleRate: Int
    ): Int {
        val presented = presentedFrames + (nowNanos - presentedNanos) * sampleRate / 1_000_000_000L
        return max(0L, min(framesRead - presented, Int.MAX_VALUE.toLong())).toInt()
    }
}
