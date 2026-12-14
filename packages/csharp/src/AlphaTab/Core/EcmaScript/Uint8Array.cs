using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.CompilerServices;

namespace AlphaTab.Core.EcmaScript;

public class Uint8Array : IEnumerable<byte>, IEnumerable<double>
{
    private readonly int _byteOffset;
    private readonly int _length;

    public double Length => _length;
    public double ByteOffset => _byteOffset;
    internal int IntLength => _length;

    public ArrayBuffer Buffer { get; }

    public Uint8Array(ArrayBuffer buffer) : this(buffer, 0, buffer.Raw.Length)
    {
    }

    public Uint8Array() : this(System.Array.Empty<byte>())
    {
    }

    public Uint8Array(byte[] data) : this(new ArrayBuffer(data))
    {
    }

    public Uint8Array(double size)
        : this(new byte[(int)size])
    {
    }

    public Uint8Array(ArrayBuffer buffer, double byteOffset, double byteLength)
    {
        Buffer = buffer;
        _byteOffset = (int)byteOffset;
        _length = (int)byteLength;
    }

    public Uint8Array(IEnumerable<int> values)
        : this(values.Select(d => unchecked((byte)d)).ToArray())
    {
    }

    public Uint8Array(IEnumerable<double> values)
        : this(values.Select(d => unchecked((byte)(long)d)).ToArray())
    {
    }

    public double this[double index]
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        get => Buffer.Raw[_byteOffset + (int)index];
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        set => Buffer.Raw[_byteOffset + (int)index] = unchecked((byte)(long)value);
    }

    internal double this[int index]
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        get => Buffer.Raw[_byteOffset + index];
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        set => Buffer.Raw[_byteOffset + index] = unchecked((byte)(long)value);
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    internal byte GetAt(int index)
    {
        return Buffer.Raw[_byteOffset + index];
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    internal void SetAt(int index, byte value)
    {
        Buffer.Raw[_byteOffset + index] = value;
    }

    /// <summary>
    /// The elements over the bytes of <see cref="Buffer"/>, so writes through the span are visible through every view on it.
    /// </summary>
    internal Span<byte> AsSpan()
    {
        return Buffer.Raw.AsSpan(_byteOffset, _length);
    }

    public Uint8Array Subarray(double begin, double end)
    {
        var s = TypedArrayHelper.ResolveIndex(begin, _length);
        var e = TypedArrayHelper.ResolveIndex(end, _length);
        return new Uint8Array(Buffer, _byteOffset + s, System.Math.Max(e - s, 0));
    }

    public Uint8Array Subarray(double begin)
    {
        return Subarray(begin, Length);
    }

    public void Set(Uint8Array subarray, double pos = 0)
    {
        if (pos < 0 || pos + subarray.Length > Length)
        {
            throw new RangeError("offset is out of bounds");
        }

        var buffer = subarray.Buffer.Raw;
        System.Buffer.BlockCopy(buffer, subarray._byteOffset, Buffer.Raw,
            (int)(_byteOffset + pos), subarray._length);
    }

    public static implicit operator Uint8Array(byte[] v)
    {
        return new Uint8Array(v);
    }

    IEnumerator<double> IEnumerable<double>.GetEnumerator()
    {
        for (var i = 0; i < _length; i++)
        {
            yield return Buffer.Raw[_byteOffset + i];
        }
    }

    public IEnumerator<byte> GetEnumerator()
    {
        for (var i = 0; i < _length; i++)
        {
            yield return Buffer.Raw[_byteOffset + i];
        }
    }

    IEnumerator IEnumerable.GetEnumerator()
    {
        return GetEnumerator();
    }

    public Uint8Array Slice(double start, double end)
    {
        var s = TypedArrayHelper.ResolveIndex(start, _length);
        var e = TypedArrayHelper.ResolveIndex(end, _length);
        var count = System.Math.Max(e - s, 0);
        var copy = new byte[count];
        System.Buffer.BlockCopy(Buffer.Raw, _byteOffset + s, copy, 0, count);
        return new Uint8Array(copy);
    }

    public Uint8Array Slice(double start)
    {
        return Slice(start, Length);
    }

    public Uint8Array Slice()
    {
        return Slice(0, Length);
    }

    public void Reverse()
    {
        System.Array.Reverse(
            Buffer.Raw,
            _byteOffset,
            _length
        );
    }

    public Uint8Array Fill(double value, double start, double end)
    {
        var s = TypedArrayHelper.ResolveIndex(start, _length);
        var e = TypedArrayHelper.ResolveIndex(end, _length);
        var from = _byteOffset + s;
        var count = System.Math.Max(e - s, 0);
        if (value == 0)
        {
            System.Array.Clear(Buffer.Raw, from, count);
        }
        else
        {
            var b = unchecked((byte)(long)value);
            for (var i = 0; i < count; i++)
            {
                Buffer.Raw[from + i] = b;
            }
        }

        return this;
    }

    public Uint8Array Fill(double value, double start)
    {
        return Fill(value, start, Length);
    }

    public Uint8Array Fill(double value)
    {
        return Fill(value, 0, Length);
    }
}
