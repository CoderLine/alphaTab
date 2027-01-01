package alphaTab.core

import alphaTab.collections.IDoubleIterable

// Elements of other iterables and iterators with the types of the public API. They are objects already.

internal fun Iterable<Double>.unboxed(): IDoubleIterable =
    this as? IDoubleIterable ?: IDoubleIterable { iterator().unboxed() }

internal fun Iterator<Double>.unboxed(): DoubleIterator = this as? DoubleIterator ?: object : DoubleIterator() {
    override fun hasNext() = this@unboxed.hasNext()
    override fun nextDouble() = this@unboxed.next()
}
