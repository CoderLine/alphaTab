package alphaTab.collections

import alphaTab.core.toInvariantString

public interface IDoubleIterable : Iterable<Double> {
    override fun iterator(): DoubleIterator
}

public class DoubleList : IDoubleIterable {
    companion object {
        private const val DefaultCapacity: Int = 4
    }

    private var _items: DoubleArray
    private var _size: Int = 0

    public val length: Double get() = _size.toDouble()

    public constructor() {
        _items = DoubleArray(0)
    }

    public constructor(size: Int) {
        _items = DoubleArray(size)
        _size = size
    }

    public constructor(vararg elements: Double) {
        _items = elements
        _size = elements.size
    }

    internal constructor(elements: IDoubleIterable) {
        _items = DoubleArray(0)
        _size = 0
        for (d in elements) {
            push(d)
        }
    }


    private constructor(elements: DoubleArray, size: Int) {
        _items = elements
        _size = size
    }

    public operator fun get(index: Int): Double {
        return _items[index]
    }

    public operator fun set(index: Int, value: Double) {
        _items[index] = value
    }

    public fun push(vararg items: Double) {
        for (item in items) {
            push(item)
        }
    }

    public fun push(item: Double) {
        val array = _items
        val size = _size
        if (size < array.size) {
            _size = size + 1
            array[size] = item
        } else {
            addWithResize(item)
        }
    }

    private fun addWithResize(item: Double) {
        val size = _size
        grow(size + 1)
        _size = (size + 1)
        _items[size] = item
    }

    private fun grow(capacity: Int) {
        var newCapacity = if (_items.isEmpty()) DefaultCapacity else 2 * _items.size
        if (newCapacity < capacity) {
            newCapacity = capacity
        }

        val newItems = DoubleArray(newCapacity)
        if (_size > 0) {
            _items.copyInto(newItems, 0, 0, _size)
        }
        _items = newItems
    }

    public fun join(separator: String): String {
        return this.map<String> { it.toInvariantString() }.joinToString(separator)
    }

    public fun <TOut> map(transform: (v: Double) -> TOut): List<TOut> {
        val mapped = List<TOut>()
        for (el in this) {
            mapped.push(transform(el))
        }
        return mapped
    }

    public fun <TOut> map(transform: (v: Double, i: Double) -> TOut): List<TOut> {
        val mapped = List<TOut>()
        for (i in 0 until _size) {
            mapped.push(transform(_items[i], i.toDouble()))
        }
        return mapped
    }

    public fun map(transform: (v: Double) -> Double): DoubleList {
        val mapped = DoubleList(_size)
        for (i in 0 until _size) {
            mapped[i] = transform(_items[i])
        }
        return mapped
    }

    internal fun map(transform: (v: Double) -> Boolean): BooleanList {
        val mapped = BooleanList(_size)
        for (i in 0 until _size) {
            mapped[i] = transform(_items[i])
        }
        return mapped
    }

    public fun map(transform: (v: Double) -> Float): FloatList {
        val mapped = FloatList(_size)
        for (i in 0 until _size) {
            mapped[i] = transform(_items[i])
        }
        return mapped
    }

    public fun map(transform: (v: Double) -> Byte): ByteList {
        val mapped = ByteList(_size)
        for (i in 0 until _size) {
            mapped[i] = transform(_items[i])
        }
        return mapped
    }

    public fun map(transform: (v: Double) -> Short): ShortList {
        val mapped = ShortList(_size)
        for (i in 0 until _size) {
            mapped[i] = transform(_items[i])
        }
        return mapped
    }

    public fun map(transform: (v: Double) -> Int): IntList {
        val mapped = IntList(_size)
        for (i in 0 until _size) {
            mapped[i] = transform(_items[i])
        }
        return mapped
    }

    @ExperimentalUnsignedTypes
    public fun map(transform: (v: Double) -> UByte): UByteList {
        val mapped = UByteList(_size)
        for (i in 0 until _size) {
            mapped[i] = transform(_items[i])
        }
        return mapped
    }

    @ExperimentalUnsignedTypes
    public fun map(transform: (v: Double) -> UShort): UShortList {
        val mapped = UShortList(_size)
        for (i in 0 until _size) {
            mapped[i] = transform(_items[i])
        }
        return mapped
    }

    @ExperimentalUnsignedTypes
    public fun map(transform: (v: Double) -> UInt): UIntList {
        val mapped = UIntList(_size)
        for (i in 0 until _size) {
            mapped[i] = transform(_items[i])
        }
        return mapped
    }

    public fun filter(predicate: (v: Double) -> Boolean): DoubleList {
        val filtered = DoubleList()
        for (i in 0 until _size) {
            val item = _items[i]
            if (predicate(item)) {
                filtered.push(item)
            }
        }
        return filtered
    }

    public fun reverse(): DoubleList {
        _items.reverse(0, _size)
        return this
    }

    public fun fill(value: Double): DoubleList {
        _items.fill(value)
        return this
    }

    public fun slice(): DoubleList {
        val copy = DoubleArray(_size) {
            _items[it]
        }
        return DoubleList(copy, _size)
    }

    public fun slice(start: Double, end: Double): DoubleList {
        val copy = _items.copyOfRange(start.toInt(), end.toInt())
        return DoubleList(copy, copy.size)
    }

    public fun pop(): Double {
        if (_size == 0) {
            return Double.NaN
        }
        _size--
        return _items[_size]
    }

    public fun sort(): DoubleList {
        _items.sort(0, _size)
        return this
    }

    public fun sort(comparison: (a: Double, b: Double) -> Double): DoubleList {
        val sorted = _items.copyOfRange(0, _size).sortedWith { a, b -> comparison(a, b).compareTo(0.0) }
        for (i in sorted.indices) {
            _items[i] = sorted[i]
        }
        return this
    }

    public fun indexOf(value: Double): Double {
        for (i in 0 until _size) {
            if (_items[i] == value) {
                return i.toDouble()
            }
        }
        return -1.0
    }

    internal fun sortDescending() {
        _items.sortDescending(0, _size)
    }

    public fun shift(): Double {
        val d = _items[0]
        if (_items.size > 1) {
            _items = _items.copyOfRange(1, _items.size)
        } else {
            _items = DoubleArray(0)
        }
        _size--
        return d
    }

    public fun spread(): DoubleArray {
        return if (_size == _items.size) _items else _items.copyOf(_size)
    }

    public override fun iterator(): DoubleIterator {
        return Iterator(this)
    }

    public fun splice(start: Double, deleteCount: Double) {
        val startIndex = start.toInt().coerceIn(0, _size)
        val removed = deleteCount.toInt().coerceIn(0, _size - startIndex)
        val firstAfterDelete = startIndex + removed
        if (firstAfterDelete < _size) {
            _items.copyInto(_items, startIndex, firstAfterDelete, _size)
        }
        this._size -= removed
    }

    public fun splice(start: Double, deleteCount: Double, vararg newElements: Double) {
        splice(start, deleteCount)
        val insertAt = start.toInt().coerceIn(0, _size)
        val inserted = newElements.size
        if (inserted == 0) {
            return
        }
        val size = _size
        if (size + inserted > _items.size) {
            grow(size + inserted)
        }
        _items.copyInto(_items, insertAt + inserted, insertAt, size)
        newElements.copyInto(_items, insertAt)
        _size = size + inserted
    }
    private class Iterator(private val list: DoubleList) : DoubleIterator() {
        private var _index = 0
        override fun hasNext(): Boolean {
            return _index < list._size
        }

        override fun nextDouble(): Double {
            if (_index >= list._size) {
                throw NoSuchElementException("List has no more elements")
            }
            val value = list[_index]
            _index++
            return value
        }
    }


    internal fun reduce(operation: (acc: Double, v: Double) -> Double, initial: Double): Double {
        var accumulator = initial
        for (element in _items) accumulator = operation(accumulator, element)
        return accumulator
    }

    public fun includes(value: Double): Boolean {
        for (i in 0 until _size) {
            if (_items[i] == value) {
                return true
            }
        }
        return false
    }

    public fun <TOut> flatMap(transform: (v: Double) -> Iterable<TOut>): List<TOut> {
        val result = List<TOut>()
        for (i in 0 until _size) {
            result.push(transform(_items[i]))
        }
        return result
    }

    public fun some(predicate: (Double) -> Boolean): Boolean {
        for (el in this) {
            if(predicate(el)) {
                return true
            }
        }
        return false
    }

    public fun every(predicate: (Double) -> Boolean): Boolean {
        for (el in this) {
            if(!predicate(el)) {
                return false
            }
        }
        return true
    }
}
