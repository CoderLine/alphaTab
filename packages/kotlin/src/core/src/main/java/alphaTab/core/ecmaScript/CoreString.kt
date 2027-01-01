package alphaTab.core.ecmaScript

import alphaTab.core.Texts

internal class CoreString {
    companion object {
        public fun fromCharCode(code: Double): String {
            return Texts.fromCharCode(code)
        }

        public fun fromCharCode(vararg codes: Double): String {
            return codes.joinToString("") { Texts.fromCharCode(it) }
        }

        public fun fromCodePoint(code: Double): String {
            return Texts.fromCodePoint(code)
        }

        public fun fromCodePoint(vararg code: Double): String {
            return code.joinToString("") { Texts.fromCodePoint(it) }
        }
    }
}
