using System.Diagnostics;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// A linear scroll of one axis from the offset it starts at, by <see cref="Stopwatch"/> time: frame
/// and timer jitter changes the number of steps, not the path. The animated scrolls of the .NET controls.
/// </summary>
internal sealed class ScrollAnimation
{
    /// <summary>A tween shorter than this shows no motion.</summary>
    private const double MinDurationMs = 10;

    private double _from;
    private double _to;
    private long _start;
    private double _durationTicks;

    public bool IsActive { get; private set; }

    /// <summary>The offset applied last, to tell the steps of the animation from other scrolls.</summary>
    public double Applied { get; set; }

    /// <summary>
    /// Scrolls from <paramref name="from"/> to <paramref name="to"/> over <paramref name="durationMs"/>. Shorter
    /// than 10 ms it is a jump: nothing animates, <see cref="Applied"/> is <paramref name="to"/> and the caller
    /// applies it at once.
    /// </summary>
    /// <returns>Whether the scroll animates.</returns>
    public bool Start(double from, double to, double durationMs)
    {
        if (durationMs < MinDurationMs)
        {
            IsActive = false;
            Applied = to;
            return false;
        }

        _from = from;
        _to = to;
        Applied = from;
        _start = Stopwatch.GetTimestamp();
        _durationTicks = durationMs * Stopwatch.Frequency / 1000.0;
        IsActive = true;
        return true;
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
            Applied = _to;
            return _to;
        }

        Applied = _from + (_to - _from) * progress;
        return Applied;
    }
}
