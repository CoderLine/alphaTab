package alphaTab.compose

import alphaTab.PlaybackRestore
import androidx.compose.runtime.saveable.Saver

/**
 * The state of an [AlphaTabComposeState] kept across a process death: what the user sees and set
 * up, without the score itself, which the app provides again as the source.
 */
internal data class AlphaTabViewState(
    val scrollX: Int = 0,
    val scrollY: Int = 0,
    val tickPosition: Double = 0.0,
    /** The start of the playback range, or -1 without range. */
    val rangeStartTick: Double = -1.0,
    val rangeEndTick: Double = -1.0,
    val isLooping: Boolean = false,
    val playbackSpeed: Double = 1.0
) {
    /** The playback part of this state, applied to a new engine. */
    fun playback(): PlaybackRestore = PlaybackRestore().also {
        it.tickPosition = tickPosition
        it.rangeStartTick = rangeStartTick
        it.rangeEndTick = rangeEndTick
        it.isLooping = isLooping
        it.playbackSpeed = playbackSpeed
    }

    companion object {
        fun of(scrollX: Int, scrollY: Int, playback: PlaybackRestore): AlphaTabViewState = AlphaTabViewState(
            scrollX = scrollX,
            scrollY = scrollY,
            tickPosition = playback.tickPosition,
            rangeStartTick = playback.rangeStartTick,
            rangeEndTick = playback.rangeEndTick,
            isLooping = playback.isLooping,
            playbackSpeed = playback.playbackSpeed
        )

        /** Saves the state as a list of values a `Bundle` holds. */
        val Saver: Saver<AlphaTabViewState, Any> = Saver(
            save = {
                arrayListOf<Any>(
                    it.scrollX,
                    it.scrollY,
                    it.tickPosition,
                    it.rangeStartTick,
                    it.rangeEndTick,
                    it.isLooping,
                    it.playbackSpeed
                )
            },
            restore = {
                val list = it as List<*>
                AlphaTabViewState(
                    scrollX = list[0] as Int,
                    scrollY = list[1] as Int,
                    tickPosition = list[2] as Double,
                    rangeStartTick = list[3] as Double,
                    rangeEndTick = list[4] as Double,
                    isLooping = list[5] as Boolean,
                    playbackSpeed = list[6] as Double
                )
            }
        )
    }
}
