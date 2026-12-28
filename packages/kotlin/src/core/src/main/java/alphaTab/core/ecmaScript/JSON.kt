package alphaTab.core.ecmaScript

import alphaTab.platform.Json

internal class JSON {
    companion object {
        fun stringify(v: String) = Json.quoteJsonString(v)
    }
}
