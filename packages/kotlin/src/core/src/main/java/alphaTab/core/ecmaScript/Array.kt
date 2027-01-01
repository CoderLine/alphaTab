package alphaTab.core.ecmaScript

import alphaTab.collections.BooleanList
import alphaTab.collections.DoubleBooleanMap
import alphaTab.collections.DoubleDoubleMap
import alphaTab.collections.DoubleList
import alphaTab.collections.DoubleObjectMap
import alphaTab.collections.IDoubleIterable
import alphaTab.collections.List
import alphaTab.collections.Lists
import alphaTab.collections.Map
import alphaTab.collections.ObjectBooleanMap
import alphaTab.collections.ObjectDoubleMap
import alphaTab.core.IArrayTuple

internal object Array {
    fun <T> from(x: Iterable<T>): List<T> = Lists.from(x)

    fun from(x: IDoubleIterable): DoubleList {
        val list = DoubleList()
        for (item in x) {
            list.add(item)
        }
        return list
    }

    fun from(x: Float32Array): DoubleList = x.toList()
    fun from(x: Float64Array): DoubleList = x.toList()
    fun from(x: Int16Array): DoubleList = x.toList()
    fun from(x: Int32Array): DoubleList = x.toList()
    fun from(x: Uint8Array): DoubleList = x.toList()

    // The entries of a map as JavaScript gives them: `[key, value]`.
    fun <K, V> from(x: Map<K, V>): List<IArrayTuple<K, V>> = Lists.from(x.entries())
    fun <V> from(x: DoubleObjectMap<V>) = Lists.from(x.entries())
    fun <K> from(x: ObjectDoubleMap<K>) = Lists.from(x.entries())
    fun <K> from(x: ObjectBooleanMap<K>) = Lists.from(x.entries())
    fun from(x: DoubleDoubleMap) = Lists.from(x.entries())
    fun from(x: DoubleBooleanMap) = Lists.from(x.entries())

    fun isArray(x: Any?): Boolean = x is List<*> || x is DoubleList || x is BooleanList
}
