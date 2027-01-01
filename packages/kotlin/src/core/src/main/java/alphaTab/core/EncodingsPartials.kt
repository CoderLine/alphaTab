package alphaTab.core

import java.nio.charset.Charset

internal object EncodingsPartials {
    fun decode(name: String, bytes: ByteArray, start: Int, count: Int): String? = try {
        String(bytes, start, count, Charset.forName(name))
    } catch (_: IllegalArgumentException) {
        // an unknown name
        null
    }

    fun encode(text: String): ByteArray = text.encodeToByteArray()
}
