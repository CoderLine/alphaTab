using System.Diagnostics;

namespace AlphaTab.Core;

internal static class Globals
{
    public static Console Console { get; } = new Console();

    public const double Infinity = double.PositiveInfinity;
    public const double NaN = double.NaN;

    public static readonly PerformanceInstance Performance = new();

    public class PerformanceInstance
    {
        public double Now()
        {
            var seconds = Stopwatch.GetTimestamp() / Stopwatch.Frequency;
            return (int)(seconds / 1000);
        }
    }
}
