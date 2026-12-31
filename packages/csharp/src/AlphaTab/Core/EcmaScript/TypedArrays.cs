using System;
using System.Collections.Generic;
using System.Linq;

namespace AlphaTab.Core.EcmaScript;

// The members of the public API of 1.x that JavaScript does not have, and access to the elements as spans.

public partial class ArrayBuffer
{
    public byte[] Raw => Block;
}

public partial class Uint8Array : IEnumerable<double>
{
    public Uint8Array(IEnumerable<int> values) : this(values.Select(v => (double)v))
    {
    }

    public static implicit operator Uint8Array(byte[] v)
    {
        return new Uint8Array(v);
    }

    IEnumerator<double> IEnumerable<double>.GetEnumerator()
    {
        return ((IEnumerable<byte>)this).Select(v => (double)v).GetEnumerator();
    }
}

public partial class Int16Array
{
    public Int16Array(IEnumerable<int> values) : this(values.Select(v => (double)v))
    {
    }

    public static Int16Array From(IEnumerable<int> values)
    {
        return new Int16Array(values);
    }

    /// <summary>
    /// The elements without a copy, unless they are in a buffer.
    /// </summary>
    internal ArraySegment<short> Data => _elements() is { Length: > 0 } elements
        ? new ArraySegment<short>(elements, _start, IntLength)
        : new ArraySegment<short>(Slice()._own);
}

public partial class Int32Array
{
    public Int32Array(IEnumerable<int> values) : this(values.Select(v => (double)v))
    {
    }

    public static Int32Array From(IEnumerable<int> values)
    {
        return new Int32Array(values);
    }
}

public partial class Float32Array
{
    public Float32Array(IEnumerable<int> values) : this(values.Select(v => (double)v))
    {
    }

    public static Float32Array From(IEnumerable<int> values)
    {
        return new Float32Array(values);
    }

    /// <summary>
    /// The elements without a copy, unless they are in a buffer.
    /// </summary>
    internal ArraySegment<float> Data => _elements() is { Length: > 0 } elements
        ? new ArraySegment<float>(elements, _start, IntLength)
        : new ArraySegment<float>(Slice()._own);
}

public partial class Float64Array
{
    public Float64Array(IEnumerable<int> values) : this(values.Select(v => (double)v))
    {
    }

    public static Float64Array From(IEnumerable<int> values)
    {
        return new Float64Array(values);
    }
}
