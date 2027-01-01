using System.Globalization;

namespace AlphaTab.Core;

internal partial class Numbers
{
    private static string _shortest(double value)
    {
#if NETSTANDARD2_0
        // .NET Framework has no shortest text
        for (var digits = 15;; digits++)
        {
            var text = value.ToString("G" + digits, CultureInfo.InvariantCulture);
            if (digits == 17 || _parse(text) == value)
            {
                return text;
            }
        }
#else
        return value.ToString(CultureInfo.InvariantCulture);
#endif
    }

    private static double _parse(string digits)
    {
        // .NET Framework refuses numbers that are too large
        return double.TryParse(digits, NumberStyles.Float, CultureInfo.InvariantCulture, out var value)
            ? value
            : double.PositiveInfinity;
    }
}
