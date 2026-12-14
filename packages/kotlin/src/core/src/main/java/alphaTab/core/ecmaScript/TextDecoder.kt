@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core.ecmaScript

import alphaTab.core.ecmaScript.ArrayBuffer
import java.nio.charset.Charset

internal class TextDecoder(encoding:String) {
    private val _encoding:String = encoding

    public fun decode(buffer: ArrayBuffer): String {
        return String(buffer.asByteArray(), 0, buffer.size, Charset.forName(_encoding))
    }

    public fun decode(buffer: Uint8Array): String {
        return String(buffer.buffer.asByteArray(), buffer.intByteOffset, buffer.intLength, Charset.forName(_encoding))
    }
}
