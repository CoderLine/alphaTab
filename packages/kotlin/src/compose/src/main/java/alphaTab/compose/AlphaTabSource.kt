package alphaTab.compose

import alphaTab.collections.DoubleList
import alphaTab.model.Score as ScoreModel
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.saveable.Saver
import android.net.Uri as AndroidUri

/**
 * The score an [AlphaTab] displays. Sources are compared by value: passing an equal source again
 * does not reload the score.
 * @since 1.10.0
 */
@Immutable
public sealed interface AlphaTabSource {
    /**
     * A file behind a URI: `content:` (e.g. from the Storage Access Framework), `file:`,
     * `android.resource:` or `http(s):`. It is read and parsed off the main thread.
     */
    public data class Uri(val uri: AndroidUri) : AlphaTabSource

    /** A file in the app's assets, e.g. `"scores/song.gp"`, read and parsed off the main thread. */
    public data class Asset(val path: String) : AlphaTabSource

    /**
     * The content of a file in any format alphaTab reads (Guitar Pro, MusicXML, Capella, …),
     * parsed off the main thread. Two sources are equal when their bytes are equal; the array must
     * not change afterwards.
     */
    public class Bytes(public val bytes: ByteArray) : AlphaTabSource {
        override fun equals(other: Any?): Boolean =
            this === other || (other is Bytes && bytes.contentEquals(other.bytes))

        override fun hashCode(): Int = bytes.contentHashCode()

        override fun toString(): String = "Bytes(${bytes.size} bytes)"
    }

    /** A score already loaded or built by the app, compared by identity. */
    public class Score(public val score: ScoreModel) : AlphaTabSource {
        override fun equals(other: Any?): Boolean = other is Score && other.score === score

        override fun hashCode(): Int = System.identityHashCode(score)

        override fun toString(): String = "Score(${score.title})"
    }

    /** A score written in alphaTex, parsed on the main thread. */
    public data class Tex(val tex: String) : AlphaTabSource

    public companion object {
        /**
         * Saves [Uri], [Asset] and [Tex] sources for `rememberSaveable`; [Bytes] and [Score] are not
         * saved, so after a process death the app has to provide them again.
         *
         * ```kotlin
         * var source by rememberSaveable(stateSaver = AlphaTabSource.Saver) {
         *     mutableStateOf<AlphaTabSource?>(AlphaTabSource.Asset("song.gp"))
         * }
         * ```
         */
        public val Saver: Saver<AlphaTabSource?, Any> = Saver(
            save = { source ->
                when (source) {
                    is Uri -> arrayListOf<Any>(KIND_URI, source.uri.toString())
                    is Asset -> arrayListOf<Any>(KIND_ASSET, source.path)
                    is Tex -> arrayListOf<Any>(KIND_TEX, source.tex)
                    is Bytes, is Score, null -> null
                }
            },
            restore = { saved ->
                val list = saved as List<*>
                val value = list[1] as String
                when (list[0]) {
                    KIND_URI -> Uri(AndroidUri.parse(value))
                    KIND_ASSET -> Asset(value)
                    KIND_TEX -> Tex(value)
                    else -> null
                }
            }
        )

        private const val KIND_URI = "uri"
        private const val KIND_ASSET = "asset"
        private const val KIND_TEX = "tex"
    }
}

/**
 * The tracks of the score an [AlphaTab] renders. Selections are compared by value: passing an
 * equal selection again does not re-render.
 * @since 1.10.0
 */
@Immutable
public sealed interface TrackSelection {
    /** The first track of the score. */
    public data object First : TrackSelection

    /** All tracks of the score. */
    public data object All : TrackSelection

    /**
     * The tracks with the given indexes (`Track.index`), in score order. Indexes outside the
     * score are ignored; an empty list renders the first track.
     */
    public data class Indexes(val indexes: List<Int>) : TrackSelection {
        public constructor(vararg indexes: Int) : this(indexes.toList())
    }
}

/** The track indexes in the form `AlphaTabApiBase.load`, `tex` and `renderScore` take. */
internal fun TrackSelection.toTrackIndexes(): DoubleList? = when (this) {
    TrackSelection.First -> null
    TrackSelection.All -> DoubleList(-1.0)
    is TrackSelection.Indexes -> DoubleList().also { list -> indexes.forEach { list.push(it.toDouble()) } }
}
