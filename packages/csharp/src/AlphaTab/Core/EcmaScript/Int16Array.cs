using System;
using System.Buffers.Binary;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;

namespace AlphaTab.Core.EcmaScript;

/// <summary>
/// Typed array over either a private <see cref="short"/>[] or, when constructed from an
/// <see cref="ArrayBuffer"/>, directly over the shared bytes of that buffer (little endian).
/// </summary>
public class Int16Array : IEnumerable<short>
{
    public static Int16Array From(IEnumerable<double> values)
    {
        return new Int16Array(values);
    }

    public static Int16Array From(IEnumerable<int> values)
    {
        return new Int16Array(values);
    }

    public bool Every(Func<double, bool> predicate)
    {
        foreach (var v in this)
        {
            if (!predicate(v))
            {
                return false;
            }
        }
        return true;
    }

    public bool Some(Func<double, bool> predicate)
    {
        foreach (var v in this)
        {
            if (predicate(v))
            {
                return true;
            }
        }
        return false;
    }

    public double Reduce(Func<double, double, double> func, double initialValue)
    {
        var accumulator = initialValue;
        foreach (var v in this)
        {
            accumulator = func(accumulator, v);
        }
        return accumulator;
    }

    public const double BYTES_PER_ELEMENT = 2;

    private readonly short[]? _array;
    private readonly ArrayBuffer? _buffer;
    private readonly int _offset;
    private readonly int _length;

    public double Length => _length;

    internal int IntLength => _length;

    internal ArrayBuffer Buffer
    {
        get
        {
            if (_buffer != null)
            {
                return _buffer;
            }

            var bytes = new byte[_length * 2];
            System.Buffer.BlockCopy(_array!, _offset * 2, bytes, 0, bytes.Length);
            return new ArrayBuffer(bytes);
        }
    }

    internal double ByteOffset => _buffer != null ? _offset : 0;
    internal double ByteLength => _length * (double)2;

    internal ArraySegment<short> Data
    {
        get
        {
            if (_array != null)
            {
                return new ArraySegment<short>(_array, _offset, _length);
            }

            return new ArraySegment<short>(ToArray());
        }
    }

    public Int16Array(short[] data)
    {
        _array = data;
        _length = data.Length;
    }

    public Int16Array(double size)
    {
        _length = (int)size;
        _array = new short[_length];
    }

    public Int16Array(IEnumerable<double> values)
    {
        _array = values.Select(d => unchecked((short)(long)d)).ToArray();
        _length = _array.Length;
    }

    public Int16Array(IEnumerable<int> values)
    {
        _array = values.Select(d => unchecked((short)d)).ToArray();
        _length = _array.Length;
    }

    public Int16Array(ArrayBuffer buffer)
        : this(buffer, 0, (buffer.Raw.Length / (double)2))
    {
    }

    public Int16Array(ArrayBuffer buffer, double byteOffset)
        : this(buffer, byteOffset, (buffer.Raw.Length - (int)byteOffset) / (double)2)
    {
    }

    public Int16Array(ArrayBuffer buffer, double byteOffset, double length)
    {
        if (byteOffset < 0 || byteOffset % 2 != 0)
        {
            throw new RangeError("start offset of Int16Array should be a multiple of 2");
        }

        if (length < 0 || byteOffset + length * 2 > buffer.Raw.Length)
        {
            throw new RangeError("Invalid typed array length: " + length);
        }

        _buffer = buffer;
        _offset = (int)byteOffset;
        _length = (int)length;
    }

    private Int16Array(short[] array, int offset, int length)
    {
        _array = array;
        _offset = offset;
        _length = length;
    }

    private Int16Array(ArrayBuffer buffer, int byteOffset, int length, bool _)
    {
        _buffer = buffer;
        _offset = byteOffset;
        _length = length;
    }

    public double this[double index]
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        get
        {
            if (_array != null)
            {
                return _array[_offset + (int)index];
            }

            return ReadAliased((int)index);
        }
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        set
        {
            if (_array != null)
            {
                _array[_offset + (int)index] = unchecked((short)(long)value);
            }
            else
            {
                WriteAliased((int)index, unchecked((short)(long)value));
            }
        }
    }

    internal double this[int index]
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        get => GetAt(index);
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        set => SetAt(index, unchecked((short)(long)value));
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    internal short GetAt(int index)
    {
        if (_array != null)
        {
            return _array[_offset + index];
        }

        return ReadAliased(index);
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    internal void SetAt(int index, short value)
    {
        if (_array != null)
        {
            _array[_offset + index] = value;
        }
        else
        {
            WriteAliased(index, value);
        }
    }

    /// <summary>
    /// The elements over the same storage, so writes through the span are visible through every view on it.
    /// A view over an <see cref="ArrayBuffer"/> reinterprets its bytes in machine byte order.
    /// </summary>
    internal Span<short> AsSpan()
    {
        return _array != null
            ? new Span<short>(_array, _offset, _length)
            : MemoryMarshal.Cast<byte, short>(_buffer!.Raw.AsSpan(_offset, _length * 2));
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    private short ReadAliased(int index)
    {
        if (unchecked((uint)index >= (uint)_length))
        {
            throw new IndexOutOfRangeException();
        }

        return BinaryPrimitives.ReadInt16LittleEndian(_buffer!.Raw.AsSpan(_offset + index * 2));
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    private void WriteAliased(int index, short v)
    {
        if (unchecked((uint)index >= (uint)_length))
        {
            throw new IndexOutOfRangeException();
        }

        BinaryPrimitives.WriteInt16LittleEndian(_buffer!.Raw.AsSpan(_offset + index * 2), v);
    }

    private short[] ToArray()
    {
        var result = new short[_length];
        for (var i = 0; i < _length; i++)
        {
            result[i] = _array != null ? _array[_offset + i] : ReadAliased(i);
        }

        return result;
    }

    /// <summary>A view over the same storage.</summary>
    public Int16Array Subarray(double start, double end)
    {
        var s = TypedArrayHelper.ResolveIndex(start, _length);
        var e = TypedArrayHelper.ResolveIndex(end, _length);
        var count = System.Math.Max(e - s, 0);
        return _array != null
            ? new Int16Array(_array, _offset + s, count)
            : new Int16Array(_buffer!, _offset + s * 2, count, false);
    }

    public Int16Array Subarray(double start)
    {
        return Subarray(start, _length);
    }

    /// <summary>A copy of the range.</summary>
    public Int16Array Slice(double start, double end)
    {
        var s = TypedArrayHelper.ResolveIndex(start, _length);
        var e = TypedArrayHelper.ResolveIndex(end, _length);
        var count = System.Math.Max(e - s, 0);
        var result = new short[count];
        for (var i = 0; i < count; i++)
        {
            result[i] = _array != null ? _array[_offset + s + i] : ReadAliased(s + i);
        }

        return new Int16Array(result);
    }

    public Int16Array Slice(double start)
    {
        return Slice(start, _length);
    }

    public Int16Array Slice()
    {
        return Slice(0, _length);
    }

    public void Set(Int16Array source, double offset = 0)
    {
        var start = (int)offset;
        if (start < 0 || start + source._length > _length)
        {
            throw new RangeError("offset is out of bounds");
        }

        if (_array != null && source._array != null)
        {
            System.Array.Copy(source._array, source._offset, _array, _offset + start, source._length);
            return;
        }

        var values = source.ToArray();
        for (var i = 0; i < values.Length; i++)
        {
            this[start + i] = values[i];
        }
    }

    public void Set(IList<double> source, double offset = 0)
    {
        var start = (int)offset;
        if (start < 0 || start + source.Count > _length)
        {
            throw new RangeError("offset is out of bounds");
        }

        for (var i = 0; i < source.Count; i++)
        {
            this[start + i] = source[i];
        }
    }

    public Int16Array Fill(double value, double start, double end)
    {
        var s = TypedArrayHelper.ResolveIndex(start, _length);
        var e = TypedArrayHelper.ResolveIndex(end, _length);
        var v = unchecked((short)(long)value);
        if (_array != null)
        {
            if (v == 0)
            {
                System.Array.Clear(_array, _offset + s, System.Math.Max(e - s, 0));
            }
            else
            {
                for (var i = s; i < e; i++)
                {
                    _array[_offset + i] = v;
                }
            }
        }
        else
        {
            for (var i = s; i < e; i++)
            {
                WriteAliased(i, v);
            }
        }

        return this;
    }

    public Int16Array Fill(double value, double start)
    {
        return Fill(value, start, _length);
    }

    public Int16Array Fill(double value)
    {
        return Fill(value, 0, _length);
    }

    public IEnumerator<short> GetEnumerator()
    {
        for (var i = 0; i < _length; i++)
        {
            yield return _array != null ? _array[_offset + i] : ReadAliased(i);
        }
    }

    IEnumerator IEnumerable.GetEnumerator()
    {
        return GetEnumerator();
    }
}
