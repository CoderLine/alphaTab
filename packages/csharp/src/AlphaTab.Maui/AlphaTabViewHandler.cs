using System;
using Microsoft.Maui;
using Microsoft.Maui.Handlers;
#if ANDROID
using PlatformView = AlphaTab.Maui.Platforms.Android.AlphaTabAndroidView;
#elif WINDOWS
using PlatformView = AlphaTab.Maui.Platforms.Windows.AlphaTabWinUIView;
#else
using PlatformView = System.Object;
#endif

namespace AlphaTab.Maui;

/// <summary>
/// Maps an <see cref="IAlphaTabView"/> to the platform view: a scrolling view drawing the engine's
/// partials and cursors on Android, a WinUI 3 control on Windows.
/// </summary>
/// <since>1.10.0</since>
public partial class AlphaTabViewHandler : ViewHandler<IAlphaTabView, PlatformView>
{
    /// <summary>Maps the engine and the cursor colours.</summary>
    public static IPropertyMapper<IAlphaTabView, AlphaTabViewHandler> Mapper =
        new PropertyMapper<IAlphaTabView, AlphaTabViewHandler>(ViewMapper)
        {
            [nameof(IAlphaTabView.Api)] = MapApi,
            [nameof(IAlphaTabView.BarCursorColor)] = MapCursorColors,
            [nameof(IAlphaTabView.BeatCursorColor)] = MapCursorColors,
            [nameof(IAlphaTabView.SelectionColor)] = MapCursorColors
        };

    /// <summary>The commands of the view; none beyond those of every view.</summary>
    public static CommandMapper<IAlphaTabView, AlphaTabViewHandler> CommandMapper = new(ViewCommandMapper);

    private AlphaTabApi? _api;
    private Action? _unsubscribe;

    /// <summary>Creates the handler with <see cref="Mapper"/> and <see cref="CommandMapper"/>.</summary>
    public AlphaTabViewHandler() : base(Mapper, CommandMapper)
    {
    }

    /// <summary>Creates the handler with custom mappers.</summary>
    public AlphaTabViewHandler(IPropertyMapper? mapper, CommandMapper? commandMapper = null)
        : base(mapper ?? Mapper, commandMapper ?? CommandMapper)
    {
    }

    /// <summary>The engine shown by the platform view, <c>null</c> while there is none.</summary>
    internal AlphaTabApi? DisplayedApi => _api;

    /// <summary>Shows the engine of the view.</summary>
    public static void MapApi(AlphaTabViewHandler handler, IAlphaTabView view)
    {
        handler.ShowApi(handler.PlatformView, view.Api);
    }

    /// <summary>Applies the cursor colours of the view.</summary>
    public static void MapCursorColors(AlphaTabViewHandler handler, IAlphaTabView view)
    {
        handler.ApplyCursorColors(view);
    }

    private void ShowApi(PlatformView platformView, AlphaTabApi? api)
    {
        if (ReferenceEquals(_api, api))
        {
            return;
        }

        _unsubscribe?.Invoke();
        _unsubscribe = null;
        _api = api;
        if (api != null)
        {
            var offBeat = api.BeatMouseDown.On(beat =>
            {
                if (IsClickGesture)
                {
                    VirtualView?.OnBeatClicked(beat);
                }
            });
            var offNote = api.NoteMouseDown.On(note =>
            {
                if (IsClickGesture)
                {
                    VirtualView?.OnNoteClicked(note);
                }
            });
            _unsubscribe = () =>
            {
                offBeat();
                offNote();
            };
        }

        BindPlatformView(platformView, api);
    }

    /// <inheritdoc />
    protected override void DisconnectHandler(PlatformView platformView)
    {
        ShowApi(platformView, null);
        base.DisconnectHandler(platformView);
    }

    /// <summary>Shows <paramref name="api"/> in <paramref name="platformView"/>, or nothing for <c>null</c>.</summary>
    partial void BindPlatformView(PlatformView platformView, AlphaTabApi? api);

    partial void ApplyCursorColors(IAlphaTabView view);
}
