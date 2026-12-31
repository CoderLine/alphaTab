package alphaTab.core

import alphaTab.collections.IBooleanIterable
import alphaTab.collections.IDoubleIterable

// The keys and values of maps with the types of the public API.

internal fun Iterable<Double>.unboxed(): IDoubleIterable = object : IDoubleIterable {
    override fun iterator() = this@unboxed.iterator().let {
        object : DoubleIterator() {
            override fun hasNext() = it.hasNext()
            override fun nextDouble() = it.next()
        }
    }
}

internal fun Iterable<Boolean>.unboxed(): IBooleanIterable = object : IBooleanIterable {
    override fun iterator() = this@unboxed.iterator().let {
        object : BooleanIterator() {
            override fun hasNext() = it.hasNext()
            override fun nextBoolean() = it.next()
        }
    }
}
