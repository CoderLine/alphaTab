package alphaTab.core.ecmaScript

import alphaTab.collections.ArrayListWithRemoveRange
import alphaTab.collections.BooleanList
import alphaTab.collections.DoubleList
import alphaTab.collections.IDoubleIterable

@Suppress("NOTHING_TO_INLINE")
internal class Array {
    companion object {
        public inline fun <T> from(x: Iterable<T>): alphaTab.collections.List<T> {
            return alphaTab.collections.List(x.toCollection(ArrayListWithRemoveRange()))
        }
        public inline fun from(x: IDoubleIterable): alphaTab.collections.DoubleList {
            return alphaTab.collections.DoubleList(x)
        }
        public fun from(x: Float32Array): alphaTab.collections.DoubleList {
            return alphaTab.collections.DoubleList(*DoubleArray(x.length.toInt()) { x[it] })
        }
        public fun from(x: Float64Array): alphaTab.collections.DoubleList {
            return alphaTab.collections.DoubleList(*DoubleArray(x.length.toInt()) { x[it] })
        }
        public fun from(x: Int16Array): alphaTab.collections.DoubleList {
            return alphaTab.collections.DoubleList(*DoubleArray(x.length.toInt()) { x[it] })
        }
        public fun from(x: Int32Array): alphaTab.collections.DoubleList {
            return alphaTab.collections.DoubleList(*DoubleArray(x.length.toInt()) { x[it] })
        }
        public fun from(x: Uint8Array): alphaTab.collections.DoubleList {
            return alphaTab.collections.DoubleList(*DoubleArray(x.length.toInt()) { x[it] })
        }
        public inline fun isArray(x:Any?):Boolean {
            return x is alphaTab.collections.List<*> || x is DoubleList || x is BooleanList
        }
    }
}
