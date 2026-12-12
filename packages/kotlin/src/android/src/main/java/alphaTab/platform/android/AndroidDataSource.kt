@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.platform.android

import alphaTab.AlphaTabSource
import alphaTab.AlphaTabSourceKind
import alphaTab.core.ecmaScript.Uint8Array
import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import java.io.FileNotFoundException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/**
 * The binary data sources `load` and `loadSoundFont` accept on Android: byte arrays, input
 * streams, [Uri]s, URI strings and asset sources.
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

        is Uri -> if (isSupported(data)) {
            { Uint8Array(read(context, data)) }
        } else {
            null
        }

        is String -> {
            val uri = Uri.parse(data)
            if (isSupported(uri)) {
                { Uint8Array(read(context, uri)) }
            } else {
                null
            }
        }

        is AlphaTabSource -> if (data.kind == AlphaTabSourceKind.Asset) {
            reader(context, assetUri(data.value as String))
        } else {
            null
        }

        else -> null
    }

    /** Whether reading [data] needs I/O (files, content providers, network, assets). */
    fun isDeferred(data: Any?): Boolean = data is Uri || data is String || data is AlphaTabSource

    /** The URI string a view can load [data] from again after a process death, if [data] is deferred. */
    fun restorableSource(data: Any?): String? = when (data) {
        is AlphaTabSource -> if (data.kind == AlphaTabSourceKind.Asset) assetUri(data.value as String).toString() else null
        is Uri, is String -> data.toString()
        else -> null
    }

    /** The `file:///android_asset/…` URI of the asset at [path]. */
    fun assetUri(path: String): Uri =
        Uri.Builder().scheme(ContentResolver.SCHEME_FILE).path(ASSET_PREFIX + path.trimStart('/')).build()

    private fun isSupported(uri: Uri): Boolean = when (uri.scheme?.lowercase()) {
        ContentResolver.SCHEME_CONTENT,
        ContentResolver.SCHEME_FILE,
        ContentResolver.SCHEME_ANDROID_RESOURCE,
        "http",
        "https" -> true

        else -> false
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
