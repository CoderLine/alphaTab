package alphaTab

import alphaTab.collections.DoubleList
import alphaTab.core.ecmaScript.Uint8Array
import alphaTab.model.Track
import java.io.InputStream
import android.net.Uri as AndroidUri

/**
 * A file behind a URI: `content:` (e.g. from the Storage Access Framework), `file:`,
 * `android.resource:` or `http(s):`. A URI without a scheme is the path of an app asset, like
 * `scores/song.gp`, or with a leading slash the path of a file, both taken as written. The file is
 * read and parsed off the main thread; sources are equal when their URI strings are.
 * @since 1.10.0
 */
public fun AlphaTabSource.Companion.url(uri: AndroidUri): AlphaTabSource = url(uri.toString())

/**
 * The content of a stream [open] returns, e.g. of an own content provider or a download. [open]
 * is called off the main thread and the stream is closed afterwards. Two sources are equal when
 * they hold the same function instance.
 * @since 1.10.0
 */
public fun AlphaTabSource.Companion.open(open: () -> InputStream): AlphaTabSource = platform(open)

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
