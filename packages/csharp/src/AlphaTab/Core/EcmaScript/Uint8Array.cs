using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.CompilerServices;

namespace AlphaTab.Core.EcmaScript;

public class Uint8Array : IEnumerable<byte>, IEnumerable<double>
{
    public double Length { get; }
    public double ByteOffset { get; }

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
        ByteOffset = byteOffset;
        Length = byteLength;
    }

    public Uint8Array(IEnumerable<int> values)
        : this(values.Select(d => (byte)d).ToArray())
    {
    }

    public Uint8Array(IEnumerable<double> values)
        : this(values.Select(d => (byte)(long)d).ToArray())
    {
    }

    public double this[double index]
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        get => Buffer.Raw[(int)ByteOffset + (int)index];
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        set => Buffer.Raw[(int)ByteOffset + (int)index] = (byte)(long)value;
    }

    public Uint8Array Subarray(double begin, double end)
    {
        var s = TypedArrayHelper.ResolveIndex(begin, (int)Length);
        var e = TypedArrayHelper.ResolveIndex(end, (int)Length);
        return new Uint8Array(Buffer, ByteOffset + s, System.Math.Max(e - s, 0));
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
        System.Buffer.BlockCopy(buffer, (int)subarray.ByteOffset, Buffer.Raw,
            (int)(ByteOffset + pos), (int)subarray.Length);
    }

    public static implicit operator Uint8Array(byte[] v)
    {
        return new Uint8Array(v);
    }

    IEnumerator<double> IEnumerable<double>.GetEnumerator()
    {
        for (var i = 0; i < Length; i++)
        {
            yield return this[i];
        }
    }

    public IEnumerator<byte> GetEnumerator()
    {
        for (var i = 0; i < Length; i++)
        {
            yield return Buffer.Raw[(int)(ByteOffset + i)];
        }
    }

    IEnumerator IEnumerable.GetEnumerator()
    {
        return GetEnumerator();
    }

    public Uint8Array Slice(double start, double end)
    {
        var s = TypedArrayHelper.ResolveIndex(start, (int)Length);
        var e = TypedArrayHelper.ResolveIndex(end, (int)Length);
        var count = System.Math.Max(e - s, 0);
        var copy = new byte[count];
        System.Buffer.BlockCopy(Buffer.Raw, (int)ByteOffset + s, copy, 0, count);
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
            (int)ByteOffset,
            (int)Length
        );
    }

    public Uint8Array Fill(double value, double start, double end)
    {
        var s = TypedArrayHelper.ResolveIndex(start, (int)Length);
        var e = TypedArrayHelper.ResolveIndex(end, (int)Length);
        var from = (int)ByteOffset + s;
        var count = System.Math.Max(e - s, 0);
        if (value == 0)
        {
            System.Array.Clear(Buffer.Raw, from, count);
        }
        else
        {
            var b = (byte)(long)value;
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
