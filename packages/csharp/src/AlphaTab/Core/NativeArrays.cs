using System;
using System.Runtime.CompilerServices;

namespace AlphaTab.Core;

internal partial class NativeArrays
{
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static bool Has<T>(T[] array, int index)
    {
        return unchecked((uint)index < (uint)array.Length);
    }

    public static void Copy<T>(T[] source, int from, T[] target, int to, int count)
    {
        System.Array.Copy(source, from, target, to, count);
    }

    public static void Fill<T>(T[] target, T value, int from, int to)
    {
        target.AsSpan(from, to - from).Fill(value);
    }

    public static T Missing<T>(T[] array)
    {
        if (typeof(T) == typeof(double))
        {
            return (T)(object)double.NaN;
        }

        if (typeof(T) == typeof(float))
        {
            return (T)(object)float.NaN;
        }

        return default(T) is null ? default! : throw new RangeError("The element no longer exists");
    }
}
