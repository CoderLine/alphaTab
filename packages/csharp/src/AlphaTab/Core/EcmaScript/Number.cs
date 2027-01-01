namespace AlphaTab.Core.EcmaScript;

internal static class Number
{
    public const double POSITIVE_INFINITY = double.PositiveInfinity;
    public const double NEGATIVE_INFINITY = double.NegativeInfinity;
    public const double MIN_SAFE_INTEGER = -9007199254740991.0;
    public const double MAX_SAFE_INTEGER = 9007199254740991.0;
    public const double NaN = double.NaN;
    public const double MAX_VALUE = double.MaxValue;
    public const double MIN_VALUE = double.Epsilon;

    public static bool IsInteger(double v)
    {
        return !double.IsNaN(v) && !double.IsInfinity(v) && System.Math.Floor(v) == v;
    }

    public static double ParseInt(char c)
    {
        return ParseInt(c.ToString());
    }

    public static double ParseInt(string s)
    {
        return ParseInt(s, 0);
    }

    public static double ParseInt(char c, double radix)
    {
        return ParseInt(c.ToString(), radix);
    }

    public static double ParseInt(string s, double radix)
    {
        return Numbers.ParseInt(s, radix);
    }

    public static double ParseFloat(string s)
    {
        return Numbers.ParseFloat(s);
    }

    public static bool IsNaN(double d)
    {
        return double.IsNaN(d);
    }

    public static bool IsFinite(double d)
    {
        return !double.IsNaN(d) && !double.IsInfinity(d);
    }
}
