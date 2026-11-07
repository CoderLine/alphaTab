using System;
using System.Collections;
using System.Collections.Generic;
using System.Runtime.CompilerServices;

namespace AlphaTab.Core.EcmaScript;

internal class Uint16Array : IEnumerable<ushort>
{
    private readonly ushort[] _data;

    public double Length => _data.Length;

    internal int IntLength => _data.Length;

    public Uint16Array(double size)
    {
        _data = new ushort[(int) size];
    }

    public double this[double index]
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        get => _data[(int) index];
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        set => _data[(int) index] = unchecked((ushort)(long)value);
    }

    internal double this[int index]
    {
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        get => _data[index];
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        set => _data[index] = unchecked((ushort)(long)value);
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    internal ushort GetAt(int index)
    {
        return _data[index];
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    internal void SetAt(int index, ushort value)
    {
        _data[index] = value;
    }

    internal Span<ushort> AsSpan()
    {
        return _data.AsSpan();
    }

    public IEnumerator<ushort> GetEnumerator()
    {
        return ((IEnumerable<ushort>)_data).GetEnumerator();
    }

    IEnumerator IEnumerable.GetEnumerator()
    {
        return GetEnumerator();
    }
}