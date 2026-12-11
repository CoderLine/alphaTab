using AlphaTab.Maui.Platforms.Windows;
using Microsoft.Maui;
using Microsoft.Maui.Platform;
using Microsoft.UI.Xaml.Media;

namespace AlphaTab.Maui;

public partial class AlphaTabViewHandler
{
    private bool IsClickGesture => (((IElementHandler)this).PlatformView as AlphaTabWinUIView)?.IsTapping ?? false;

    /// <inheritdoc />
    protected override AlphaTabWinUIView CreatePlatformView()
    {
        return new AlphaTabWinUIView();
    }

    partial void BindPlatformView(AlphaTabWinUIView platformView, AlphaTabApi? api)
    {
        platformView.Bind(api?.Surface);
    }

    partial void ApplyCursorColors(IAlphaTabView view)
    {
        PlatformView.SetCursorBrushes(new SolidColorBrush(view.BarCursorColor.ToWindowsColor()),
            new SolidColorBrush(view.BeatCursorColor.ToWindowsColor()),
            new SolidColorBrush(view.SelectionColor.ToWindowsColor()));
    }
}
