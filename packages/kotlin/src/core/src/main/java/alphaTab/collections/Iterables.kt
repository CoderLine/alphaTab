@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.collections

// The iterables and iterators of the public API whose elements need no object: Kotlin has none of its own for
// iterables and for unsigned numbers.

public interface IDoubleIterable : Iterable<Double> {
    override fun iterator(): DoubleIterator
}

public interface IFloatIterable : Iterable<Float> {
    override fun iterator(): FloatIterator
}

public interface IIntIterable : Iterable<Int> {
    override fun iterator(): IntIterator
}

public interface IShortIterable : Iterable<Short> {
    override fun iterator(): ShortIterator
}

public interface IByteIterable : Iterable<Byte> {
    override fun iterator(): ByteIterator
}

public interface IBooleanIterable : Iterable<Boolean> {
    override fun iterator(): BooleanIterator
}

public interface IUByteIterable : Iterable<UByte> {
    override fun iterator(): UByteIterator
}

public interface IUShortIterable : Iterable<UShort> {
    override fun iterator(): UShortIterator
}

public interface IUIntIterable : Iterable<UInt> {
    override fun iterator(): UIntIterator
}

/**
 * An iterator over `UByte` values that implementations provide unboxed through `nextUByte`.
 */
public abstract class UByteIterator : Iterator<UByte> {
    final override fun next(): UByte = nextUByte()

    public abstract fun nextUByte(): UByte
}

/**
 * An iterator over `UShort` values that implementations provide unboxed through `nextUShort`.
 */
public abstract class UShortIterator : Iterator<UShort> {
    final override fun next(): UShort = nextUShort()

    public abstract fun nextUShort(): UShort
}

/**
 * An iterator over `UInt` values that implementations provide unboxed through `nextUInt`.
 */
public abstract class UIntIterator : Iterator<UInt> {
    final override fun next(): UInt = nextUInt()

    public abstract fun nextUInt(): UInt
}
