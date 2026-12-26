using AlphaTab.Maui.Platforms.Android;
using Microsoft.Maui;
using Microsoft.Maui.Platform;

namespace AlphaTab.Maui;

public partial class AlphaTabViewHandler
{
    private bool IsClickGesture => (((IElementHandler)this).PlatformView as AlphaTabAndroidView)?.IsTapping ?? false;

    /// <inheritdoc />
    protected override AlphaTabAndroidView CreatePlatformView()
    {
        return new AlphaTabAndroidView(Context);
    }

    partial void BindPlatformView(AlphaTabAndroidView platformView, AlphaTabApi? api)
    {
        platformView.Bind(api?.Surface);
    }

    partial void ApplyCursorColors(IAlphaTabView view)
    {
        PlatformView.SetCursorColors(view.BarCursorFillColor.ToPlatform(), view.BeatCursorFillColor.ToPlatform(),
            view.SelectionFillColor.ToPlatform());
    }
}
