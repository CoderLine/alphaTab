package alphaTab.platform.android

/**
 * The playback cursors and the playback range selection of an engine, as a host draws them.
 *
 * Positions are in content space (device pixels, see [ContentRect]). The beat cursor moves
 * linearly from [beatCursorStartX] to [beatCursorTargetX] over [beatCursorTransitionMillis],
 * starting at [beatCursorTransitionStartNanos] on the [System.nanoTime] clock, which is also the
 * clock of `Choreographer` frame times. [beatCursorX] gives the position for a frame time; a host
 * keeps requesting frames while [isBeatCursorAnimating] is true.
 *
 * All members are used on the main thread.
 * @since 1.10.0
 */
public class CursorModel internal constructor(
    private val clock: () -> Long = System::nanoTime
) {
    private val _listeners: ArrayList<() -> Unit> = ArrayList()
    private val _selection: ArrayList<ContentRect> = ArrayList()

    /** Device pixels per alphaTab unit, applied to positions set after a change. */
    internal var scale: Double = 1.0

    /** Whether the engine shows cursors (`PlayerSettings.enableCursor` and an active player). */
    public var isVisible: Boolean = false
        private set

    /** The bounds of the bar cursor, or `null` before the first placement. */
    public var barCursor: ContentRect? = null
        private set

    /** The top edge of the beat cursor. */
    public var beatCursorTop: Float = 0f
        private set

    /** The bottom edge of the beat cursor. */
    public var beatCursorBottom: Float = 0f
        private set

    /** The width of the beat cursor; it is drawn centered on its x position. */
    public var beatCursorWidth: Float = 0f
        private set

    /** Whether the beat cursor was placed at least once since the cursors became visible. */
    public var hasBeatCursor: Boolean = false
        private set

    /** The x position where the current beat cursor transition starts. */
    public var beatCursorStartX: Float = 0f
        private set

    /** The x position the current beat cursor transition ends at. */
    public var beatCursorTargetX: Float = 0f
        private set

    /** The start time of the current beat cursor transition, see [System.nanoTime]. */
    public var beatCursorTransitionStartNanos: Long = 0L
        private set

    /** The duration of the current beat cursor transition, 0 for a placement without animation. */
    public var beatCursorTransitionMillis: Double = 0.0
        private set

    /** The highlighted blocks of the playback range selection. */
    public val selection: List<ContentRect>
        get() = _selection

    /** The x position of the beat cursor at [frameTimeNanos]. */
    public fun beatCursorX(frameTimeNanos: Long): Float {
        val duration = beatCursorTransitionMillis
        if (duration <= 0.0) {
            return beatCursorTargetX
        }
        val elapsedMillis = (frameTimeNanos - beatCursorTransitionStartNanos) / 1_000_000.0
        val progress = (elapsedMillis / duration).coerceIn(0.0, 1.0)
        return (beatCursorStartX + (beatCursorTargetX - beatCursorStartX) * progress).toFloat()
    }

    /** Whether the beat cursor still moves at [frameTimeNanos]. */
    public fun isBeatCursorAnimating(frameTimeNanos: Long): Boolean {
        val duration = beatCursorTransitionMillis
        return duration > 0.0 &&
            (frameTimeNanos - beatCursorTransitionStartNanos) / 1_000_000.0 < duration
    }

    /**
     * Registers a listener called after any cursor, transition or selection change.
     * @return A function removing the listener again.
     */
    public fun addChangeListener(listener: () -> Unit): () -> Unit {
        _listeners.add(listener)
        return { _listeners.remove(listener) }
    }

    internal fun show() {
        isVisible = true
        barCursor = null
        hasBeatCursor = false
        beatCursorTransitionMillis = 0.0
        _selection.clear()
        notifyChanged()
    }

    internal fun hide() {
        isVisible = false
        barCursor = null
        hasBeatCursor = false
        _selection.clear()
        notifyChanged()
    }

    internal fun placeBarCursor(x: Double, y: Double, w: Double, h: Double) {
        barCursor = toContent(x, y, w, h)
        notifyChanged()
    }

    /** Places the beat cursor centered on [x] (alphaTab units) and stops its transition. */
    internal fun placeBeatCursor(x: Double, y: Double, w: Double, h: Double) {
        val px = (x * scale).toFloat()
        beatCursorTop = (y * scale).toFloat()
        beatCursorBottom = ((y + h) * scale).toFloat()
        beatCursorWidth = (w * BEAT_CURSOR_WIDTH * scale).toFloat()
        beatCursorStartX = px
        beatCursorTargetX = px
        beatCursorTransitionMillis = 0.0
        hasBeatCursor = true
        notifyChanged()
    }

    /** Moves the beat cursor from its current position to [x] (alphaTab units) in [durationMillis]. */
    internal fun transitionBeatCursorTo(durationMillis: Double, x: Double) {
        val now = clock()
        beatCursorStartX = beatCursorX(now)
        beatCursorTargetX = (x * scale).toFloat()
        beatCursorTransitionStartNanos = now
        beatCursorTransitionMillis = if (durationMillis.isNaN()) 0.0 else maxOf(durationMillis, 0.0)
        notifyChanged()
    }

    /** Stops the beat cursor at its current position. */
    internal fun stopBeatCursor() {
        if (beatCursorTransitionMillis > 0.0) {
            val x = beatCursorX(clock())
            beatCursorStartX = x
            beatCursorTargetX = x
            beatCursorTransitionMillis = 0.0
            notifyChanged()
        }
    }

    internal fun clearSelection() {
        if (_selection.isNotEmpty()) {
            _selection.clear()
            notifyChanged()
        }
    }

    internal fun addSelection(x: Double, y: Double, w: Double, h: Double) {
        _selection.add(toContent(x, y, w, h))
        notifyChanged()
    }

    private fun toContent(x: Double, y: Double, w: Double, h: Double) = ContentRect(
        (x * scale).toFloat(),
        (y * scale).toFloat(),
        ((x + w) * scale).toFloat(),
        ((y + h) * scale).toFloat()
    )

    private fun notifyChanged() {
        for (l in _listeners.toTypedArray()) {
            l()
        }
    }

    private companion object {
        /** Width of the beat cursor per unit of the width the cursor handlers place it with. */
        const val BEAT_CURSOR_WIDTH = 3.0
    }
}
