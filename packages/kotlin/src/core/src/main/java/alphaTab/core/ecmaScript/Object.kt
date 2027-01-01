package alphaTab.core.ecmaScript

import alphaTab.collections.List
import alphaTab.core.ArrayTuple
import alphaTab.core.Enums
import alphaTab.core.IArrayTuple
import alphaTab.core.toDouble

internal class Object {
    companion object {
        fun <TKey, TValue> entries(v: Record<TKey, TValue>): List<IArrayTuple<String, TValue>> {
            val entries = List<IArrayTuple<String, Any>>()

            for (item in v) {
                val value = item.value as Any?
                if (value != null) {
                    entries.push(ArrayTuple(item.key.toString(), value))
                }
            }

            @Suppress("UNCHECKED_CAST")
            return entries as List<IArrayTuple<String, TValue>>
        }

        fun values(type: Any?): List<Any> = List(*Enums.values(type)).map<Any> { v -> v.value.toDouble() }
    }
}
