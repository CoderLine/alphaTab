package alphaTab.collections

import alphaTab.core.toDouble
import alphaTab.core.toTemplate

internal class ArrayListWithRemoveRange<T> : ArrayList<T> {

    constructor() : super()
    constructor(c: Collection<T>) : super(c)


    public override fun removeRange(startIndex: Int, endIndex: Int) {
        super.removeRange(startIndex, endIndex);
    }
}

public class List<T> : Iterable<T> {
    internal val _data: ArrayListWithRemoveRange<T>

    val length: Double
        get() = _data.size.toDouble()

    public constructor() {
        _data = ArrayListWithRemoveRange()
    }

    public constructor(vararg items: T) {
        _data = items.toCollection(ArrayListWithRemoveRange())
    }

    @Suppress("UNCHECKED_CAST")
    public constructor(size: Int) {
        _data = ArrayListWithRemoveRange()
        var remaining = size
        while (remaining-- > 0) {
            _data.add(null as T)
        }
    }

    internal constructor(items: ArrayListWithRemoveRange<T>) {
        _data = items
    }

    internal constructor(items: kotlin.collections.List<T>) {
        _data = items.toCollection(ArrayListWithRemoveRange())
    }

    internal constructor(items: alphaTab.collections.List<T>) {
        _data = items._data.toCollection(ArrayListWithRemoveRange())
    }

    public override fun iterator(): Iterator<T> {
        return _data.iterator()
    }

    public fun push(item: T) {
        _data.add(item)
    }

    public fun fill(item: T): List<T> {
        _data.fill(item)
        return this
    }

    public fun push(vararg items: T) {
        _data.addAll(items)
    }

    internal fun push(items: Iterable<T>) {
        _data.addAll(items)
    }

    public operator fun get(index: Int): T {
        return _data[index]
    }

    public operator fun set(index: Int, value: T) {
        _data[index] = value
    }

    public fun filter(predicate: (T) -> Boolean): List<T> {
        return List(_data.filter(predicate))
    }

    internal inline fun <reified TCast> filter(predicate: (T) -> Boolean): List<TCast> {
        return List(_data.filter(predicate).map {
            it as TCast
        })
    }

    internal fun findIndex(predicate: (T) -> Boolean): Double {
        return _data.indexOfFirst(predicate).toDouble()
    }

    public fun some(predicate: (T) -> Boolean): Boolean {
        return _data.any(predicate)
    }

    public fun every(predicate: (T) -> Boolean): Boolean {
        return _data.all(predicate)
    }

    public fun includes(value: T): Boolean {
        return _data.contains(value)
    }

    public fun indexOf(value: T): Double {
        return _data.indexOf(value).toDouble()
    }

    public fun pop(): T {
        return _data.removeAt(_data.lastIndex)
    }

    public fun unshift(item: T) {
        _data.add(0, item)
    }

    public fun sort(comparison: (a: T, b: T) -> Double): List<T> {
        // Sign-only conversion: `.toInt()` truncates and can overflow when
        // the JS-style comparator returns values outside Int range
        // (e.g. packed sort keys at 2^40).
        _data.sortWith { a, b ->
            val d = comparison(a, b)
            if (d < 0) -1 else if (d > 0) 1 else 0
        }
        return this
    }

    public fun <TOut> map(transform: (v: T) -> TOut): List<TOut> {
        return List(_data.map(transform))
    }

    public fun <TOut> map(transform: (v: T, i: Double) -> TOut): List<TOut> {
        return List(_data.mapIndexed { i, v -> transform(v, i.toDouble()) })
    }

    public fun <TOut> flatMap(transform: (v: T) -> Iterable<TOut>): List<TOut> {
        return List(_data.flatMap(transform))
    }

    public fun map(transform: (v: T) -> Double): DoubleList {
        val mapped = DoubleList(_data.size)
        _data.forEachIndexed { index, item ->
            mapped[index] = transform(item)
        }
        return mapped
    }

    @kotlin.jvm.JvmName("mapToInt")
    public fun map(transform: (v: T) -> Int): IntList {
        val mapped = IntList(_data.size)
        _data.forEachIndexed { index, item ->
            mapped[index] = transform(item)
        }
        return mapped
    }

    @kotlin.jvm.JvmName("mapToShort")
    public fun map(transform: (v: T) -> Short): ShortList {
        val mapped = ShortList(_data.size)
        _data.forEachIndexed { index, item ->
            mapped[index] = transform(item)
        }
        return mapped
    }

    @kotlin.jvm.JvmName("mapToByte")
    public fun map(transform: (v: T) -> Byte): ByteList {
        val mapped = ByteList(_data.size)
        _data.forEachIndexed { index, item ->
            mapped[index] = transform(item)
        }
        return mapped
    }

    @ExperimentalUnsignedTypes
    @kotlin.jvm.JvmName("mapToUByte")
    public fun map(transform: (v: T) -> UByte): UByteList {
        val mapped = UByteList(_data.size)
        _data.forEachIndexed { index, item ->
            mapped[index] = transform(item)
        }
        return mapped
    }

    @ExperimentalUnsignedTypes
    @kotlin.jvm.JvmName("mapToUShort")
    public fun map(transform: (v: T) -> UShort): UShortList {
        val mapped = UShortList(_data.size)
        _data.forEachIndexed { index, item ->
            mapped[index] = transform(item)
        }
        return mapped
    }

    @ExperimentalUnsignedTypes
    @kotlin.jvm.JvmName("mapToUInt")
    public fun map(transform: (v: T) -> UInt): UIntList {
        val mapped = UIntList(_data.size)
        _data.forEachIndexed { index, item ->
            mapped[index] = transform(item)
        }
        return mapped
    }

    @kotlin.jvm.JvmName("mapToFloat")
    public fun map(transform: (v: T) -> Float): FloatList {
        val mapped = FloatList(_data.size)
        _data.forEachIndexed { index, item ->
            mapped[index] = transform(item)
        }
        return mapped
    }

    @kotlin.jvm.JvmName("mapToBoolean")
    internal fun map(transform: (v: T) -> Boolean): BooleanList {
        val mapped = BooleanList(_data.size)
        _data.forEachIndexed { index, item ->
            mapped[index] = transform(item)
        }
        return mapped
    }


    internal fun reduce(operation: (acc: Double, v: T) -> Double, initial: Double): Double {
        var accumulator = initial
        for (element in _data) accumulator = operation(accumulator, element)
        return accumulator
    }

    public fun reverse(): List<T> {
        _data.reverse()
        return this
    }

    public fun slice(): List<T> {
        return List(ArrayListWithRemoveRange(_data))
    }

    public fun slice(start: Double): List<T> {
        return List(ArrayListWithRemoveRange(_data.subList(start.toInt(), _data.size)))
    }

    public fun slice(start: Double, end: Double): List<T> {
        val size = _data.size
        val s = if (start < 0) maxOf(size + start.toInt(), 0) else minOf(start.toInt(), size)
        val e = if (end < 0) maxOf(size + end.toInt(), 0) else minOf(end.toInt(), size)
        return List(ArrayListWithRemoveRange(_data.subList(s, maxOf(s, e))))
    }

    public fun shift(): T {
        return _data.removeAt(0)
    }

    public fun splice(start: Double): List<T> {
        var actualStart = start.toInt()
        if (actualStart < 0) {
            actualStart += _data.size
        }
        if (actualStart < 0) {
            actualStart = 0
        }
        if (actualStart >= _data.size) {
            return List()
        }

        val remove = List(ArrayListWithRemoveRange(_data.subList(actualStart, _data.size)))
        _data.removeRange(actualStart, _data.size)
        return remove
    }

    public fun splice(start: Double, deleteCount: Double, vararg newElements: T): List<T> {
        var actualStart = start.toInt()
        if (actualStart < 0) {
            actualStart += _data.size
        }
        val deleteEnd = actualStart + maxOf(deleteCount.toInt(), 0)

        val remove = List(ArrayListWithRemoveRange(_data.subList(actualStart, deleteEnd)))
        _data.removeRange(actualStart, deleteEnd)
        _data.addAll(actualStart, newElements.toList())
        return remove
    }

    public fun splice(start: Double, deleteCount: Double, newElements: Iterable<T>): List<T> {
        var actualStart = start.toInt()
        if (actualStart < 0) {
            actualStart += _data.size
        }
        val deleteEnd = actualStart + maxOf(deleteCount.toInt(), 0)

        val remove = List(ArrayListWithRemoveRange(_data.subList(actualStart, deleteEnd)))
        _data.removeRange(actualStart, deleteEnd)
        _data.addAll(actualStart, newElements.toList())
        return remove
    }

    public fun join(separator: String): String {
        return _data.map { it.toTemplate() }.joinToString(separator)
    }
}

internal inline fun <reified T> List<T>.toArray(): Array<T> {
    return this._data.toTypedArray()
}
