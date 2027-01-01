using System;
using System.Collections.Generic;
using System.Linq;

namespace AlphaTab.Core.EcmaScript;

internal static class Math
{
    private static readonly Random Rnd = new Random();
    public static double PI => System.Math.PI;
    public const double SQRT2 = 1.4142135623730951;
    public const double SQRT1_2 = 0.7071067811865476;
    public const double LN2 = 0.6931471805599453;
    public const double LN10 = 2.302585092994046;

    public static double Random()
    {
        return Rnd.NextDouble();
    }

    public static double Abs(double v)
    {
        return System.Math.Abs(v);
    }

    public static double Max(params double[] items)
    {
        return items.Aggregate(double.NegativeInfinity, System.Math.Max);
    }

    public static double Max(IEnumerable<double> items)
    {
        return items.Aggregate(double.NegativeInfinity, System.Math.Max);
    }

    public static double Min(params double[] items)
    {
        return items.Aggregate(double.PositiveInfinity, System.Math.Min);
    }

    public static double Min(IEnumerable<double> items)
    {
        return items.Aggregate(double.PositiveInfinity, System.Math.Min);
    }

    public static double Max(double a, double b)
    {
        return System.Math.Max(a, b);
    }

    public static double Min(double a, double b)
    {
        return System.Math.Min(a, b);
    }

    public static double Exp(double e)
    {
        return System.Math.Exp(e);
    }

    public static double Log(double d)
    {
        return System.Math.Log(d);
    }

    public static double Pow(double x, double y)
    {
        return System.Math.Pow(x, y);
    }

    public static double Floor(double d)
    {
        return System.Math.Floor(d);
    }

    public static double Round(double d)
    {
        return Numbers.Round(d);
    }

    public static double Sin(double a)
    {
        return System.Math.Sin(a);
    }

    public static double Cos(double a)
    {
        return System.Math.Cos(a);
    }

    public static double Atan(double a)
    {
        return System.Math.Atan(a);
    }
    public static double Atan2(double y, double x)
    {
        return System.Math.Atan2(y, x);
    }

    public static double Log2(double d)
    {
        return System.Math.Log(d, 2);
    }

    public static double Sqrt(double d)
    {
        return System.Math.Sqrt(d);
    }

    public static double Ceil(double d)
    {
        return System.Math.Ceiling(d);
    }

    public static double Asin(double d)
    {
        return System.Math.Asin(d);
    }

    public static double Tan(double d)
    {
        return System.Math.Tan(d);
    }

    public static double Log10(double d)
    {
        return System.Math.Log10(d);
    }

    /// <summary>
    /// 32-bit integer multiplication with ToInt32 operands and a wrapped result (ECMAScript Math.imul).
    /// </summary>
    public static double Imul(double a, double b)
    {
        return unchecked(Numbers.ToInt32(a) * Numbers.ToInt32(b));
    }

    /// <summary>
    /// Rounds to the nearest single-precision value (ECMAScript Math.fround).
    /// </summary>
    public static double Trunc(double d)
    {
        return System.Math.Truncate(d);
    }

    public static double Fround(double d)
    {
        return (float)d;
    }
}
