using AlphaTab.Model;
using Microsoft.Maui;
using Color = Microsoft.Maui.Graphics.Color;

namespace AlphaTab.Maui;

/// <summary>The virtual view <see cref="AlphaTabViewHandler"/> maps to the platform views.</summary>
/// <since>1.10.0</since>
public interface IAlphaTabView : IView
{
    /// <summary>The engine to display, <c>null</c> while the view has none.</summary>
    AlphaTabApi? Api { get; }

    /// <summary>The fill of the bar cursor.</summary>
    Color BarCursorFillColor { get; }

    /// <summary>The fill of the beat cursor.</summary>
    Color BeatCursorFillColor { get; }

    /// <summary>The fill of the playback range selection.</summary>
    Color SelectionFillColor { get; }

    /// <summary>Called by the handler when the user tapped or clicked <paramref name="beat"/>.</summary>
    void OnBeatClicked(Beat beat);

    /// <summary>Called by the handler when the user tapped or clicked <paramref name="note"/>.</summary>
    void OnNoteClicked(Note note);
}
