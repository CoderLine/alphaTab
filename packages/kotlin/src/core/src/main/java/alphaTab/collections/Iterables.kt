package alphaTab.collections

// Iterables of the public API whose elements need no object. Kotlin has iterators for them, but no iterables.

public fun interface IDoubleIterable : Iterable<Double> {
    override fun iterator(): DoubleIterator
}

public fun interface IBooleanIterable : Iterable<Boolean> {
    override fun iterator(): BooleanIterator
}
