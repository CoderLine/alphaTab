@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core.ecmaScript

internal class TextEncoder {
    public fun encode(str: String): alphaTab.core.ecmaScript.Uint8Array {
        return alphaTab.core.ecmaScript.Uint8Array(str.encodeToByteArray().asUByteArray())
    }
}
