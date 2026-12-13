package alphaTab.compose

import alphaTab.AlphaTabSource
import alphaTab.AlphaTabSourceKind
import alphaTab.TrackSelection
import alphaTab.collections.DoubleList
import alphaTab.core.ecmaScript.Uint8Array
import alphaTab.model.Track
import androidx.compose.runtime.saveable.Saver
import android.net.Uri as AndroidUri

/**
 * A file behind a URI: `content:` (e.g. from the Storage Access Framework), `file:`,
 * `android.resource:` or `http(s):`. It is read and parsed off the main thread.
 * @since 1.10.0
 */
public fun AlphaTabSource.Companion.uri(uri: AndroidUri): AlphaTabSource = url(uri.toString())

/**
 * The content of a file in any format alphaTab reads, see [AlphaTabSource.bytes]. The array must not
 * change afterwards.
 * @since 1.10.0
 */
public fun AlphaTabSource.Companion.bytes(data: ByteArray): AlphaTabSource = bytes(Uint8Array(data))

/**
 * The tracks with the given indexes (`Track.index`), see [TrackSelection.indexes].
 * @since 1.10.0
 */
public fun TrackSelection.Companion.indexes(vararg indexes: Int): TrackSelection =
    TrackSelection.indexes(indexes.asIterable())

/**
 * The tracks with the given indexes (`Track.index`), see [TrackSelection.indexes].
 * @since 1.10.0
 */
public fun TrackSelection.Companion.indexes(indexes: Iterable<Int>): TrackSelection =
    TrackSelection.indexes(DoubleList().also { list -> indexes.forEach { list.push(it.toDouble()) } })

/**
 * The given tracks, e.g. tracks picked from `Score.tracks`, see [TrackSelection.tracks].
 * @since 1.10.0
 */
public fun TrackSelection.Companion.tracks(tracks: Iterable<Track>): TrackSelection =
    TrackSelection.indexes(DoubleList().also { list -> tracks.forEach { list.push(it.index) } })

/**
 * Saves URL, asset and alphaTex sources for `rememberSaveable`; other sources are not saved, so
 * after a process death the app has to provide them again.
 *
 * ```kotlin
 * var source by rememberSaveable(stateSaver = AlphaTabSource.Saver) {
 *     mutableStateOf<AlphaTabSource?>(AlphaTabSource.asset("song.gp"))
 * }
 * ```
 * @since 1.10.0
 */
public val AlphaTabSource.Companion.Saver: Saver<AlphaTabSource?, Any>
    get() = SourceSaver

private val SourceSaver: Saver<AlphaTabSource?, Any> = Saver(
    save = { source ->
        when (source?.kind) {
            AlphaTabSourceKind.Url, AlphaTabSourceKind.Asset, AlphaTabSourceKind.Tex ->
                arrayListOf<Any>(source.kind.value, source.value as String)

            else -> null
        }
    },
    restore = { saved ->
        val list = saved as List<*>
        val value = list[1] as String
        when (AlphaTabSourceKind.fromValue((list[0] as Int).toDouble())) {
            AlphaTabSourceKind.Url -> AlphaTabSource.url(value)
            AlphaTabSourceKind.Asset -> AlphaTabSource.asset(value)
            AlphaTabSourceKind.Tex -> AlphaTabSource.tex(value)
            else -> null
        }
    }
)
