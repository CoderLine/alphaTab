@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.platform.android

import alphaTab.AlphaTabSource
import alphaTab.AlphaTabSourceKind
import alphaTab.core.ecmaScript.Uint8Array
import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * The binary data sources `load` and `loadSoundFont` accept on Android: byte arrays, input
 * streams, functions opening an input stream (`AlphaTabSource.open`), [Uri]s, URI strings and
 * asset sources. A URI without a scheme is the path of a file if it starts with a slash, otherwise
 * the path of an app asset, both taken as written, without percent-decoding.
 */
internal object AndroidDataSource {
    private const val ASSET_PREFIX = "/android_asset/"
    private const val TIMEOUT_MILLIS = 30_000

    /**
     * Returns a function reading [data], or `null` if [data] is not a supported source. Input
     * streams are read before this function returns, so the caller keeps owning them; the
     * returned function may run on any thread.
     */
    fun reader(context: Context, data: Any?): (() -> Uint8Array)? = when (data) {
        is Uint8Array -> {
            { data }
        }

        is ByteArray -> {
            { Uint8Array(data) }
        }

        is UByteArray -> {
            { Uint8Array(data) }
        }

        is InputStream -> {
            val bytes = data.readBytes()
            ({ Uint8Array(bytes) })
        }

        is Uri -> uriReader(context, data)

        is String -> uriReader(context, Uri.parse(data))

        is Function0<*> -> {
            { Uint8Array((data() as InputStream).use { it.readBytes() }) }
        }

        is AlphaTabSource -> if (data.kind == AlphaTabSourceKind.Asset) {
            uriReader(context, assetUri(data.value as String))
        } else {
            null
        }

        else -> null
    }

    /** Whether reading [data] needs I/O (files, content providers, network, assets). */
    fun isDeferred(data: Any?): Boolean =
        data is Uri || data is String || data is AlphaTabSource || data is Function0<*>

    /** The `file:///android_asset/…` URI of the asset at [path]. */
    fun assetUri(path: String): Uri =
        Uri.Builder().scheme(ContentResolver.SCHEME_FILE).path(ASSET_PREFIX + path.trimStart('/')).build()

    private fun uriReader(context: Context, uri: Uri): (() -> Uint8Array)? {
        val resolved = resolve(uri) ?: return null
        return { Uint8Array(read(context, resolved)) }
    }

    /** The absolute URI to read for [uri], `null` if it is not supported. */
    internal fun resolve(uri: Uri): Uri? = when (uri.scheme?.lowercase()) {
        null -> {
            val path = uri.toString()
            when {
                path.isEmpty() || path.startsWith("//") -> null
                path.startsWith("/") -> Uri.fromFile(File(path))
                else -> assetUri(path)
            }
        }

        ContentResolver.SCHEME_CONTENT,
        ContentResolver.SCHEME_FILE,
        ContentResolver.SCHEME_ANDROID_RESOURCE,
        "http",
        "https" -> uri

        else -> null
    }

    private fun read(context: Context, uri: Uri): ByteArray {
        val scheme = uri.scheme?.lowercase()
        val path = uri.path ?: ""
        val stream: InputStream = when {
            scheme == ContentResolver.SCHEME_FILE && path.startsWith(ASSET_PREFIX) ->
                context.assets.open(path.substring(ASSET_PREFIX.length))

            scheme == "http" || scheme == "https" -> {
                val connection = URL(uri.toString()).openConnection() as HttpURLConnection
                connection.connectTimeout = TIMEOUT_MILLIS
                connection.readTimeout = TIMEOUT_MILLIS
                connection.inputStream
            }

            else -> context.contentResolver.openInputStream(uri)
                ?: throw FileNotFoundException("Could not open $uri")
        }
        return stream.use { it.readBytes() }
    }
}
