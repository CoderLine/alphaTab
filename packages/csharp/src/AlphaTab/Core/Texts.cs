using System;
using System.Runtime.CompilerServices;

namespace AlphaTab.Core;

internal static partial class Texts
{
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static int UnitAt(string text, int index)
    {
        return text[index];
    }

    public static string Part(string text, int from, int to)
    {
        return text.Substring(from, to - from);
    }

    public static int Find(string text, string part, int from)
    {
        return text.IndexOf(part, from, StringComparison.Ordinal);
    }

    private static string _ofUnit(int unit)
    {
        return ((char)unit).ToString();
    }
}
