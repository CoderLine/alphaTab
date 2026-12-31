@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core.ecmaScript

import java.nio.charset.Charset

internal class TextDecoder(encoding:String) {
    private val _encoding:String = encoding

    public fun decode(buffer: ArrayBuffer): String {
        return String(buffer.block, 0, buffer.intByteLength, Charset.forName(_encoding))
    }

    public fun decode(buffer: Uint8Array): String {
        return String(buffer.buffer.asByteArray(), buffer.byteOffset.toInt(), buffer.intLength, Charset.forName(_encoding))
    }
}
