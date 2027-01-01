package alphaTab.core.ecmaScript

import alphaTab.core.Texts

internal class CoreString {
    companion object {
        public fun fromCharCode(code: Double): String = Texts.fromCharCode(code)

        public fun fromCharCode(vararg codes: Double): String = codes.joinToString("") { Texts.fromCharCode(it) }

        public fun fromCodePoint(code: Double): String = Texts.fromCodePoint(code)

        public fun fromCodePoint(vararg codes: Double): String = codes.joinToString("") { Texts.fromCodePoint(it) }
    }
}
