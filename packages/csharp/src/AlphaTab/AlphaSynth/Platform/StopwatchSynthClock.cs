using System.Diagnostics;
using AlphaTab.AlphaSynth.Player;

namespace AlphaTab.AlphaSynth.Platform
{
    /// <summary>
    /// The .NET <see cref="ISynthClock"/>: the time of <see cref="Stopwatch"/> in milliseconds, which
    /// all threads of the process share. The player clock of the UI thread reads the same time, so a
    /// media line published there can be followed on a synthesis thread.
    /// </summary>
    internal sealed class StopwatchSynthClock : ISynthClock
    {
        private static readonly double MillisecondsPerTimestamp = 1000.0 / Stopwatch.Frequency;

        /// <summary>The shared instance; the clock holds no state.</summary>
        public static readonly StopwatchSynthClock Instance = new();

        /// <summary>The current <see cref="Stopwatch"/> time in milliseconds.</summary>
        public static double Milliseconds()
        {
            return Stopwatch.GetTimestamp() * MillisecondsPerTimestamp;
        }

        public double Now()
        {
            return Milliseconds();
        }
    }
}
