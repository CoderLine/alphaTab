package alphaTab.io

import alphaTab.collections.Map

internal object JsonHelperPartials {
    @Suppress("UNCHECKED_CAST")
    fun _asMap(value: Any?): Map<String, Any?>? = when (value) {
        // the keys of our own serialization are always texts
        is Map<*, *> -> value as Map<String, Any?>
        is kotlin.collections.Map<*, *> -> Map<String, Any?>().also { for ((k, v) in value) it.set(k.toString(), v) }
        else -> null
    }
}
