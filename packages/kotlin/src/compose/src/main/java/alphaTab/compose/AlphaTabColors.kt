package alphaTab.compose

import alphaTab.ControlDefaults
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color

/**
 * The colors an [AlphaTab] draws its playback cursors and the playback range selection with.
 * Create them with [AlphaTabDefaults.colors].
 * @since 1.10.0
 */
@Immutable
public class AlphaTabColors internal constructor(
    /** The fill of the cursor highlighting the played bar. */
    public val barCursor: Color,
    /** The fill of the cursor marking the played beat. */
    public val beatCursor: Color,
    /** The fill of the highlighted playback range. */
    public val selection: Color
) {
    /** A copy with the given colors replaced. */
    public fun copy(
        barCursor: Color = this.barCursor,
        beatCursor: Color = this.beatCursor,
        selection: Color = this.selection
    ): AlphaTabColors = AlphaTabColors(barCursor, beatCursor, selection)

    override fun equals(other: Any?): Boolean =
        this === other || (other is AlphaTabColors &&
            barCursor == other.barCursor &&
            beatCursor == other.beatCursor &&
            selection == other.selection)

    override fun hashCode(): Int {
        var result = barCursor.hashCode()
        result = 31 * result + beatCursor.hashCode()
        result = 31 * result + selection.hashCode()
        return result
    }

    override fun toString(): String =
        "AlphaTabColors(barCursor=$barCursor, beatCursor=$beatCursor, selection=$selection)"
}

/**
 * Default values of [AlphaTab].
 * @since 1.10.0
 */
public object AlphaTabDefaults {
    /** The default fill of the bar cursor: translucent yellow, as on the web and in `AlphaTabView`. */
    public val BarCursorColor: Color = composeColorOf(ControlDefaults.barCursorColor)

    /** The default fill of the beat cursor: translucent blue, as on the web and in `AlphaTabView`. */
    public val BeatCursorColor: Color = composeColorOf(ControlDefaults.beatCursorColor)

    /** The default fill of the playback range selection: faint blue, as on the web and in `AlphaTabView`. */
    public val SelectionColor: Color = composeColorOf(ControlDefaults.selectionColor)

    /** The cursor and selection colors, alphaTab's defaults unless given. */
    public fun colors(
        barCursor: Color = BarCursorColor,
        beatCursor: Color = BeatCursorColor,
        selection: Color = SelectionColor
    ): AlphaTabColors = AlphaTabColors(barCursor, beatCursor, selection)
}

private fun composeColorOf(color: alphaTab.model.Color): Color =
    Color(red = color.r.toInt(), green = color.g.toInt(), blue = color.b.toInt(), alpha = color.a.toInt())
