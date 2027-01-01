﻿using System.Collections.Generic;
using System.Linq;

namespace AlphaTab.Core.EcmaScript;

internal static class String
{
    public static string FromCharCode(double code)
    {
        return Texts.FromCharCode(code);
    }

    public static string FromCharCode(params double[] codes)
    {
        return string.Concat(codes.Select(FromCharCode));
    }

    public static string FromCodePoint(double code)
    {
        return Texts.FromCodePoint(code);
    }

    public static string FromCodePoint(IList<double> codes)
    {
        return string.Concat(codes.Select(FromCodePoint));
    }
}
