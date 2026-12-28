using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;

namespace AlphaTab.Core.EcmaScript;

/// <summary>
/// Typed array over either a private <see cref="double"/>[] or, when constructed from an
/// <see cref="ArrayBuffer"/>, directly over the shared bytes of that buffer (little endian).
/// </summary>
public class Float64Array : IEnumerable<double>
{
    public static Float64Array From(IEnumerable<double> values)
    {
        return new Float64Array(values);
    }

    public static Float64Array From(IEnumerable<int> values)
    {
        return new Float64Array(values);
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

    public const double BYTES_PER_ELEMENT = 8;

    private readonly double[]? _array;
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

            var bytes = new byte[_length * 8];
            System.Buffer.BlockCopy(_array!, _offset * 8, bytes, 0, bytes.Length);
            return new ArrayBuffer(bytes);
        }
    }

    internal double ByteOffset => _buffer != null ? _offset : 0;
    internal double ByteLength => _length * (double)8;

    internal ArraySegment<double> Data
    {
        get
        {
            if (_array != null)
            {
                return new ArraySegment<double>(_array, _offset, _length);
            }

            return new ArraySegment<double>(ToArray());
        }
    }

    public Float64Array(double[] data)
    {
        _array = data;
        _length = data.Length;
    }

    public Float64Array(double size)
    {
        _length = (int)size;
        _array = new double[_length];
    }

    public Float64Array(IEnumerable<double> values)
    {
        _array = values.Select(d => (double)d).ToArray();
        _length = _array.Length;
    }

    public Float64Array(IEnumerable<int> values)
    {
        _array = values.Select(d => (double)d).ToArray();
        _length = _array.Length;
    }

    public Float64Array(ArrayBuffer buffer)
        : this(buffer, 0, (buffer.Raw.Length / (double)8))
    {
    }

    public Float64Array(ArrayBuffer buffer, double byteOffset)
        : this(buffer, byteOffset, (buffer.Raw.Length - (int)byteOffset) / (double)8)
    {
    }

    public Float64Array(ArrayBuffer buffer, double byteOffset, double length)
    {
        if (byteOffset < 0 || byteOffset % 8 != 0)
        {
            throw new RangeError("start offset of Float64Array should be a multiple of 8");
        }

        if (length < 0 || byteOffset + length * 8 > buffer.Raw.Length)
        {
            throw new RangeError("Invalid typed array length: " + length);
        }

        _buffer = buffer;
        _offset = (int)byteOffset;
        _length = (int)length;
    }

    private Float64Array(double[] array, int offset, int length)
    {
        _array = array;
        _offset = offset;
        _length = length;
    }

    private Float64Array(ArrayBuffer buffer, int byteOffset, int length, bool _)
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
                _array[_offset + (int)index] = (double)value;
            }
            else
            {
                WriteAliased((int)index, (double)value);
            }
        }
    }

    internal double this[int index]
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        get => GetAt(index);
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        set => SetAt(index, (double)value);
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    internal double GetAt(int index)
    {
        if (_array != null)
        {
            return _array[_offset + index];
        }

        return ReadAliased(index);
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    internal void SetAt(int index, double value)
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
    internal Span<double> AsSpan()
    {
        return _array != null
            ? new Span<double>(_array, _offset, _length)
            : MemoryMarshal.Cast<byte, double>(_buffer!.Raw.AsSpan(_offset, _length * 8));
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    private double ReadAliased(int index)
    {
        if (unchecked((uint)index >= (uint)_length))
        {
            throw new IndexOutOfRangeException();
        }

        var raw = _buffer!.Raw;
        var p = _offset + index * 8;
        if (BitConverter.IsLittleEndian)
        {
            return MemoryMarshal.Read<double>(raw.AsSpan(p));
        }

        return ByteAccess.ReadFloat64(raw, p, true);
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    private void WriteAliased(int index, double v)
    {
        if (unchecked((uint)index >= (uint)_length))
        {
            throw new IndexOutOfRangeException();
        }

        var raw = _buffer!.Raw;
        var p = _offset + index * 8;
        if (BitConverter.IsLittleEndian)
        {
            MemoryMarshal.Cast<byte, double>(raw.AsSpan(p, 8))[0] = v;
        }
        else
        {
            ByteAccess.WriteFloat64(raw, p, v, true);
        }
    }

    private double[] ToArray()
    {
        var result = new double[_length];
        for (var i = 0; i < _length; i++)
        {
            result[i] = _array != null ? _array[_offset + i] : ReadAliased(i);
        }

        return result;
    }

    /// <summary>A view over the same storage.</summary>
    public Float64Array Subarray(double start, double end)
    {
        var s = TypedArrayHelper.ResolveIndex(start, _length);
        var e = TypedArrayHelper.ResolveIndex(end, _length);
        var count = System.Math.Max(e - s, 0);
        return _array != null
            ? new Float64Array(_array, _offset + s, count)
            : new Float64Array(_buffer!, _offset + s * 8, count, false);
    }

    public Float64Array Subarray(double start)
    {
        return Subarray(start, _length);
    }

    /// <summary>A copy of the range.</summary>
    public Float64Array Slice(double start, double end)
    {
        var s = TypedArrayHelper.ResolveIndex(start, _length);
        var e = TypedArrayHelper.ResolveIndex(end, _length);
        var count = System.Math.Max(e - s, 0);
        var result = new double[count];
        for (var i = 0; i < count; i++)
        {
            result[i] = _array != null ? _array[_offset + s + i] : ReadAliased(s + i);
        }

        return new Float64Array(result);
    }

    public Float64Array Slice(double start)
    {
        return Slice(start, _length);
    }

    public Float64Array Slice()
    {
        return Slice(0, _length);
    }

    public void Set(Float64Array source, double offset = 0)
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

    public Float64Array Fill(double value, double start, double end)
    {
        var s = TypedArrayHelper.ResolveIndex(start, _length);
        var e = TypedArrayHelper.ResolveIndex(end, _length);
        var v = (double)value;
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

    public Float64Array Fill(double value, double start)
    {
        return Fill(value, start, _length);
    }

    public Float64Array Fill(double value)
    {
        return Fill(value, 0, _length);
    }

    public IEnumerator<double> GetEnumerator()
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
