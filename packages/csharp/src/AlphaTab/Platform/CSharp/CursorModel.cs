using System;
using System.Collections.Generic;
using System.Diagnostics;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// The playback cursors and the playback range selection of an engine, as a host draws them.
/// </summary>
/// <remarks>
/// Positions are in content space (device pixels, see <see cref="ContentRect"/>). The beat cursor moves
/// linearly from <see cref="BeatCursorStartX"/> to <see cref="BeatCursorTargetX"/> over
/// <see cref="BeatCursorTransitionDuration"/>, starting at <see cref="BeatCursorTransitionStart"/> on the
/// clock of <see cref="CurrentTime"/>. Hosts interpolating per frame draw <see cref="BeatCursorX"/> and keep
/// requesting frames while <see cref="IsBeatCursorAnimating"/> is true; hosts with compositor animations
/// start a linear animation with the same start, target and duration.
///
/// All members are used on the UI thread.
/// </remarks>
/// <since>1.10.0</since>
public sealed class CursorModel
{
    /// <summary>Width of the beat cursor per unit of the width the cursor handlers place it with.</summary>
    private const double BeatCursorWidthFactor = 3.0;

    private static readonly Func<TimeSpan> StopwatchClock =
        () => TimeSpan.FromSeconds(Stopwatch.GetTimestamp() / (double)Stopwatch.Frequency);

    private readonly Func<TimeSpan> _clock;
    private readonly List<Action> _listeners = new();
    private readonly List<ContentRect> _selection = new();

    internal CursorModel(Func<TimeSpan>? clock = null)
    {
        _clock = clock ?? StopwatchClock;
    }

    /// <summary>Device pixels per alphaTab unit, applied to positions set after a change.</summary>
    internal double Scale { get; set; } = 1.0;

    /// <summary>The current time on the clock of <see cref="BeatCursorTransitionStart"/>.</summary>
    public TimeSpan CurrentTime => _clock();

    /// <summary>Whether the engine shows cursors (<c>Player.EnableCursor</c> and an active player).</summary>
    public bool IsVisible { get; private set; }

    /// <summary>The bounds of the bar cursor, or <c>null</c> before the first placement.</summary>
    public ContentRect? BarCursor { get; private set; }

    /// <summary>The top edge of the beat cursor.</summary>
    public float BeatCursorTop { get; private set; }

    /// <summary>The bottom edge of the beat cursor.</summary>
    public float BeatCursorBottom { get; private set; }

    /// <summary>The width of the beat cursor; it is drawn centered on its x position.</summary>
    public float BeatCursorWidth { get; private set; }

    /// <summary>Whether the beat cursor was placed at least once since the cursors became visible.</summary>
    public bool HasBeatCursor { get; private set; }

    /// <summary>The x position where the current beat cursor transition starts.</summary>
    public float BeatCursorStartX { get; private set; }

    /// <summary>The x position the current beat cursor transition ends at.</summary>
    public float BeatCursorTargetX { get; private set; }

    /// <summary>The start time of the current beat cursor transition, see <see cref="CurrentTime"/>.</summary>
    public TimeSpan BeatCursorTransitionStart { get; private set; }

    /// <summary>
    /// The duration of the current beat cursor transition, <see cref="TimeSpan.Zero"/> for a placement
    /// without animation.
    /// </summary>
    public TimeSpan BeatCursorTransitionDuration { get; private set; }

    /// <summary>The highlighted blocks of the playback range selection.</summary>
    public IReadOnlyList<ContentRect> Selection => _selection;

    /// <summary>The x position of the beat cursor at <paramref name="time"/>.</summary>
    public float BeatCursorX(TimeSpan time)
    {
        var duration = BeatCursorTransitionDuration.TotalMilliseconds;
        if (duration <= 0)
        {
            return BeatCursorTargetX;
        }

        var elapsed = (time - BeatCursorTransitionStart).TotalMilliseconds;
        var progress = System.Math.Min(System.Math.Max(elapsed / duration, 0.0), 1.0);
        return (float)(BeatCursorStartX + (BeatCursorTargetX - BeatCursorStartX) * progress);
    }

    /// <summary>Whether the beat cursor still moves at <paramref name="time"/>.</summary>
    public bool IsBeatCursorAnimating(TimeSpan time)
    {
        return BeatCursorTransitionDuration > TimeSpan.Zero &&
               time - BeatCursorTransitionStart < BeatCursorTransitionDuration;
    }

    /// <summary>Registers a listener called after any cursor, transition or selection change.</summary>
    /// <returns>An action removing the listener again.</returns>
    public Action AddChangeListener(Action listener)
    {
        _listeners.Add(listener);
        return () => _listeners.Remove(listener);
    }

    internal void Show()
    {
        IsVisible = true;
        BarCursor = null;
        HasBeatCursor = false;
        BeatCursorTransitionDuration = TimeSpan.Zero;
        _selection.Clear();
        NotifyChanged();
    }

    internal void Hide()
    {
        IsVisible = false;
        BarCursor = null;
        HasBeatCursor = false;
        _selection.Clear();
        NotifyChanged();
    }

    internal void PlaceBarCursor(double x, double y, double w, double h)
    {
        BarCursor = ToContent(x, y, w, h);
        NotifyChanged();
    }

    /// <summary>Places the beat cursor centered on <paramref name="x"/> (alphaTab units) and stops its transition.</summary>
    internal void PlaceBeatCursor(double x, double y, double w, double h)
    {
        var px = (float)(x * Scale);
        BeatCursorTop = (float)(y * Scale);
        BeatCursorBottom = (float)((y + h) * Scale);
        BeatCursorWidth = (float)(w * BeatCursorWidthFactor * Scale);
        BeatCursorStartX = px;
        BeatCursorTargetX = px;
        BeatCursorTransitionDuration = TimeSpan.Zero;
        HasBeatCursor = true;
        NotifyChanged();
    }

    /// <summary>
    /// Moves the beat cursor from its current position to <paramref name="x"/> (alphaTab units) in
    /// <paramref name="durationMs"/>.
    /// </summary>
    internal void TransitionBeatCursorTo(double durationMs, double x)
    {
        var now = _clock();
        BeatCursorStartX = BeatCursorX(now);
        BeatCursorTargetX = (float)(x * Scale);
        BeatCursorTransitionStart = now;
        BeatCursorTransitionDuration = double.IsNaN(durationMs) || durationMs <= 0
            ? TimeSpan.Zero
            : TimeSpan.FromMilliseconds(durationMs);
        NotifyChanged();
    }

    /// <summary>Stops the beat cursor at its current position.</summary>
    internal void StopBeatCursor()
    {
        if (BeatCursorTransitionDuration > TimeSpan.Zero)
        {
            var x = BeatCursorX(_clock());
            BeatCursorStartX = x;
            BeatCursorTargetX = x;
            BeatCursorTransitionDuration = TimeSpan.Zero;
            NotifyChanged();
        }
    }

    internal void ClearSelection()
    {
        if (_selection.Count > 0)
        {
            _selection.Clear();
            NotifyChanged();
        }
    }

    internal void AddSelection(double x, double y, double w, double h)
    {
        _selection.Add(ToContent(x, y, w, h));
        NotifyChanged();
    }

    private ContentRect ToContent(double x, double y, double w, double h)
    {
        return new ContentRect(
            (float)(x * Scale),
            (float)(y * Scale),
            (float)((x + w) * Scale),
            (float)((y + h) * Scale)
        );
    }

    private void NotifyChanged()
    {
        foreach (var l in _listeners.ToArray())
        {
            l();
        }
    }
}
