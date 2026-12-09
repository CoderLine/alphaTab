using System;
using System.Collections;
using System.Collections.Generic;
using System.Runtime.CompilerServices;

namespace AlphaTab.Core.EcmaScript;

internal class Uint32Array : IEnumerable<uint>
{
    private readonly uint[] _data;

    public double Length => _data.Length;

    internal int IntLength => _data.Length;

    public Uint32Array(double size)
    {
        _data = new uint[(int) size];
    }

    public double this[double index]
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        get => _data[(int) index];
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        set => _data[(int) index] = unchecked((uint)(long)value);
    }

    internal double this[int index]
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        get => _data[index];
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        set => _data[index] = unchecked((uint)(long)value);
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    internal uint GetAt(int index)
    {
        return _data[index];
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    internal void SetAt(int index, uint value)
    {
        _data[index] = value;
    }

    internal Span<uint> AsSpan()
    {
        return _data.AsSpan();
    }

    public IEnumerator<uint> GetEnumerator()
    {
        return ((IEnumerable<uint>) _data).GetEnumerator();
    }

    IEnumerator IEnumerable.GetEnumerator()
    {
        return GetEnumerator();
    }
}