namespace AlphaTab.Platform.CSharp;

/// <summary>
/// The scrollable viewport of a host displaying an engine, implemented by the host.
/// </summary>
/// <remarks>
/// All values are device pixels. The scrollable area starts <see cref="ContentLeft"/> and
/// <see cref="ContentTop"/> before the score, so the content position (see <see cref="ContentRect"/>)
/// shown at the top left corner of the viewport is (<c>ScrollX - ContentLeft</c>,
/// <c>ScrollY - ContentTop</c>). The engine calls the members on the UI thread only.
/// </remarks>
/// <since>1.10.0</since>
public interface IScrollPort
{
    /// <summary>
    /// The width of the visible area without the space before and after the score; the score is laid out
    /// for it.
    /// </summary>
    int ViewportWidth { get; }

    /// <summary>The height of the visible area without the space above and below the score.</summary>
    int ViewportHeight { get; }

    /// <summary>The horizontal scroll offset.</summary>
    int ScrollX { get; }

    /// <summary>The vertical scroll offset.</summary>
    int ScrollY { get; }

    /// <summary>
    /// The horizontal distance between the start of the scrollable area and the score, e.g. a content
    /// padding; 0 when the score starts at the scrollable area.
    /// </summary>
    int ContentLeft { get; }

    /// <summary>
    /// The vertical distance between the start of the scrollable area and the score, e.g. a content
    /// padding; 0 when the score starts at the scrollable area.
    /// </summary>
    int ContentTop { get; }

    /// <summary>
    /// Scrolls horizontally to <paramref name="offset"/>, animated over <paramref name="durationMs"/>
    /// or immediately for 0. A host reports the new offsets through
    /// <see cref="AlphaTabSurface.ViewportChanged"/> while it scrolls.
    /// </summary>
    void ScrollToX(int offset, int durationMs);

    /// <summary>Scrolls vertically to <paramref name="offset"/>, see <see cref="ScrollToX"/>.</summary>
    void ScrollToY(int offset, int durationMs);

    /// <summary>Stops scroll animations started by <see cref="ScrollToX"/> and <see cref="ScrollToY"/>.</summary>
    void StopScrolling();
}
