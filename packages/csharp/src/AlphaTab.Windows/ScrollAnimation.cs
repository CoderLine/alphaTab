using System.Diagnostics;

namespace AlphaTab
{
    /// <summary>
    /// A linear scroll of one axis from the offset it starts at, by <see cref="Stopwatch"/> time: frame
    /// and timer jitter changes the number of steps, not the path.
    /// </summary>
    internal sealed class ScrollAnimation
    {
        private double _from;
        private double _to;
        private long _start;
        private double _durationTicks;

        public bool IsActive { get; private set; }

        /// <summary>The offset applied last, to tell the steps of the animation from other scrolls.</summary>
        public double Applied { get; set; }

        public void Start(double from, double to, int durationMs)
        {
            _from = from;
            _to = to;
            Applied = from;
            _start = Stopwatch.GetTimestamp();
            _durationTicks = durationMs * (double)Stopwatch.Frequency / 1000.0;
            IsActive = true;
        }

        public void Stop()
        {
            IsActive = false;
        }

        /// <summary>The offset at <paramref name="timestamp"/> (<see cref="Stopwatch.GetTimestamp"/>); the last step ends the animation.</summary>
        public double Step(long timestamp)
        {
            var progress = System.Math.Min(1.0, (timestamp - _start) / _durationTicks);
            if (progress >= 1)
            {
                IsActive = false;
            }

            Applied = _from + (_to - _from) * progress;
            return Applied;
        }
    }
}
