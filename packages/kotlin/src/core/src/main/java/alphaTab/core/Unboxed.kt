package alphaTab.core

import alphaTab.collections.IBooleanIterable
import alphaTab.collections.IDoubleIterable

// The keys and values of maps and the elements of sets with the types of the public API.

/** An iterator whose steps leave their number in [value]. */
internal class DoubleGenerator : DoubleIterator() {
    var value = 0.0
    lateinit var steps: Iterator<Unit>
    override fun hasNext() = steps.hasNext()
    override fun nextDouble(): Double {
        steps.next()
        return value
    }
}

/** `iterator { yield(item) }` for numbers without an object for each: `it.value = item; yield(Unit)`. */
internal inline fun doubleIterator(crossinline block: suspend SequenceScope<Unit>.(DoubleGenerator) -> Unit) =
    DoubleGenerator().also { it.steps = iterator { block(it) } }

internal fun Iterable<Double>.unboxed(): IDoubleIterable = this as? IDoubleIterable ?: object : IDoubleIterable {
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
