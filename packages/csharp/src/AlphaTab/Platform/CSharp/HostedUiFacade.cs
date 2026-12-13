using System;
using System.IO;
using System.Threading;
using AlphaTab.Rendering;
using AlphaTab.Rendering.Utils;
using AlphaTab.Synth;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// The UI facade of engines that outlive the controls displaying them: the view state lives in the
/// models of <see cref="Surface"/>, which the attached host draws.
/// </summary>
/// <remarks>
/// The facade reads the <see cref="Settings"/> from the settings container once in
/// <see cref="Initialize"/> and keeps no reference to the container or to any control. Hosts derive from
/// it to provide the audio device, the backing-track player and their URI schemes and assets (see <see cref="ManagedUiFacade{TSettings}.Load"/>).
///
/// The facade is created on the UI thread; its models change only there.
/// </remarks>
/// <typeparam name="TSettings">The settings container the engine is created with.</typeparam>
/// <since>1.10.0</since>
public class HostedUiFacade<TSettings> : ManagedUiFacade<TSettings>
    where TSettings : class
{
    private readonly Func<TSettings, Settings> _settingsOf;
    private readonly Action<Action> _post;
    private readonly int _uiThreadId;
    private readonly SourceApplier _sources = new();
    private AlphaTabSource? _pendingSource;
    private TrackSelection _pendingTracks = TrackSelection.First;
    private bool _isSourcePending;
    private int _sourceLoadGeneration = -1;
    private AlphaTabState? _state;
    private bool _isDestroyed;

    /// <param name="settingsOf">Reads the settings from the settings container passed to
    /// <see cref="Initialize"/>.</param>
    /// <param name="images">Converts the rendered partials into the images of the host.</param>
    /// <param name="post">Runs an action on the UI thread, asynchronously. Without one, actions are
    /// posted to the <see cref="SynchronizationContext"/> current at construction.</param>
    public HostedUiFacade(Func<TSettings, Settings> settingsOf, IRenderImageAdapter images,
        Action<Action>? post = null)
        : this(settingsOf, images, post, null)
    {
    }

    internal HostedUiFacade(Func<TSettings, Settings> settingsOf, IRenderImageAdapter images,
        Action<Action>? post, Func<TimeSpan>? clock)
    {
        _settingsOf = settingsOf;
        _post = post ?? Synth.AlphaSynth.CurrentContextPost();
        _uiThreadId = Thread.CurrentThread.ManagedThreadId;
        Surface = new AlphaTabSurface(images, RunOnUiThread, _post, clock);
    }

    /// <summary>The models and the host attachment of the engine, used by the controls displaying it.</summary>
    public AlphaTabSurface Surface { get; }

    /// <summary>
    /// The observable state of the engine. It follows the events of the engine before every handler the
    /// app registers, so handlers read the state of the event they handle.
    /// </summary>
    /// <exception cref="InvalidOperationException">No engine was created with this facade yet.</exception>
    public AlphaTabState State => _state ??
                                  throw new InvalidOperationException("The facade has no engine yet.");

    /// <inheritdoc />
    public override IContainer RootContainer => Surface.RootContainer;

    /// <inheritdoc />
    public override IEventEmitter RootContainerBecameVisible => Surface.RootContainer.RootContainerBecameVisible;

    /// <summary>
    /// Whether the host draws images only, as every alphaTab control does: the engine then rejects the
    /// SVG engine on creation and reports a later switch to it through the <c>Error</c> event.
    /// </summary>
    internal virtual bool DrawsImagesOnly => false;

    /// <inheritdoc />
    /// <exception cref="NotSupportedException"><see cref="DrawsImagesOnly"/> is set and the settings select
    /// the SVG engine.</exception>
    public override void Initialize(AlphaTabApiBase<TSettings> api, TSettings settings)
    {
        var resolved = _settingsOf(settings);
        if (DrawsImagesOnly)
        {
            ControlDefaults.RejectUnsupportedEngine(resolved);
            api.SettingsUpdated.On(() =>
            {
                if (!ControlDefaults.IsSupportedEngine(api.Settings))
                {
                    api.OnError(new AlphaTabError(AlphaTabErrorType.General, ControlDefaults.SvgEngineMessage));
                }
            });
        }

        InitializeApi(api);
        api.Settings = resolved;
        _state = AlphaTabState.Create(api);
        Surface.RenderSurface.RequestRender = id => api.Renderer.RenderResult(id);
        Surface.DensityChanged = () =>
        {
            if (api.Score != null)
            {
                api.UpdateSettings();
                api.Render();
            }
        };
    }

    /// <summary>
    /// Applies the source and the track selection of a control: a new source is loaded, a change of the
    /// tracks renders the displayed score again (also one loaded through the engine), and an unchanged
    /// combination does nothing. <c>null</c> keeps the displayed score and the source applied last, so a
    /// control passing that source again (e.g. a view created anew for the engine) loads nothing. A load
    /// renders the tracks of the latest call once it completes. Errors are reported through the
    /// <c>Error</c> event.
    /// </summary>
    /// <remarks>
    /// The calls of one UI turn are applied together once the turn ends: the tracks of the last call
    /// and the last source other than <c>null</c>. Properties a control sets one after another (e.g. from
    /// XAML, in any order) therefore never load or render an intermediate combination.
    /// </remarks>
    public void ApplySource(AlphaTabSource? source, TrackSelection tracks)
    {
        _pendingSource = source ?? _pendingSource;
        _pendingTracks = tracks;
        if (_isSourcePending)
        {
            return;
        }

        _isSourcePending = true;
        _post(ApplyPendingSource);
    }

    private void ApplyPendingSource()
    {
        var source = _pendingSource;
        _pendingSource = null;
        _isSourcePending = false;
        if (_isDestroyed)
        {
            return;
        }

        switch (_sources.Next(source, _pendingTracks, Api.Score != null))
        {
            case SourceAction.RenderTracks render:
                if (Api.Score is { } score && !IsSourceLoadPending)
                {
                    Api.RenderScore(score, render.Tracks.ToTrackIndexes(score));
                }

                break;
            case SourceAction.Load load:
                LoadSource(load.Source);
                break;
        }
    }

    private bool IsSourceLoadPending => IsLoadPending && LoadGeneration == _sourceLoadGeneration;

    private void LoadSource(AlphaTabSource source)
    {
        try
        {
            var accepted = Load(source,
                score => Api.RenderScore(score, _sources.Tracks.ToTrackIndexes(score)),
                Api.OnError);
            if (!accepted)
            {
                Api.OnError(new AlphaTabError(AlphaTabErrorType.General,
                    $"The source {source} is not supported by this control."));
            }
            else if (IsLoadPending)
            {
                _sourceLoadGeneration = LoadGeneration;
            }
        }
        catch (Exception e)
        {
            Api.OnError(e);
        }
    }

    /// <inheritdoc />
    protected override void PostToUIThread(Action action)
    {
        _post(action);
    }

    private void RunOnUiThread(Action action)
    {
        if (Thread.CurrentThread.ManagedThreadId == _uiThreadId)
        {
            action();
        }
        else
        {
            _post(action);
        }
    }

    /// <summary>
    /// The default sound font of the player: the resource the AlphaTab.SoundFont package embeds into the app,
    /// <c>null</c> when the app has none.
    /// </summary>
    protected override Stream? OpenDefaultSoundFont()
    {
        return DefaultSoundFont.Open();
    }

    /// <summary>The player of <see cref="PlayerMode.EnabledBackingTrack"/>; none by default.</summary>
    public override IAlphaSynth? CreateBackingTrackPlayer()
    {
        return null;
    }

    /// <inheritdoc />
    public override void Destroy()
    {
        _isDestroyed = true;
        DestroyLoads();
        _state?.Dispose();
        Surface.DetachAny();
        Surface.RenderSurface.Clear();
        Surface.Cursors.Hide();
    }

    /// <inheritdoc />
    public override IContainer CreateCanvasElement()
    {
        return Surface.CanvasContainer;
    }

    /// <inheritdoc />
    public override void TriggerEvent(IContainer container, string eventName, object? details = null,
        IMouseEventArgs? originalEvent = null)
    {
        // .NET code receives the events through the emitters of the API object.
    }

    /// <inheritdoc />
    public override void InitialRender()
    {
        Api.Renderer.PreRender.On(_ => Surface.RenderSurface.Clear());
        RootContainerBecameVisible.On(() =>
        {
            Api.Renderer.Width = RootContainer.Width;
            Api.Renderer.UpdateSettings(Api.Settings);
            RenderTracks();
        });
    }

    /// <inheritdoc />
    protected override void RenderTracks()
    {
        if (Api.Score != null)
        {
            Api.Render();
        }
    }

    /// <inheritdoc />
    public override void BeginAppendRenderResults(RenderFinishedEventArgs? renderResults)
    {
        if (renderResults != null)
        {
            PostToUIThread(() =>
            {
                if (!_isDestroyed)
                {
                    Surface.RenderSurface.Add(renderResults);
                }
            });
        }
    }

    /// <inheritdoc />
    public override void BeginUpdateRenderResults(RenderFinishedEventArgs? renderResults)
    {
        if (renderResults == null)
        {
            return;
        }

        PostToUIThread(() =>
        {
            if (_isDestroyed)
            {
                (renderResults.RenderResult as IDisposable)?.Dispose();
                renderResults.RenderResult = null;
                return;
            }

            Surface.RenderSurface.Fill(renderResults);
        });
    }

    /// <inheritdoc />
    public override void DestroyCursors()
    {
        RunOnUiThread(Surface.Cursors.Hide);
    }

    /// <inheritdoc />
    public override Cursors CreateCursors()
    {
        RunOnUiThread(Surface.Cursors.Show);
        return new Cursors(
            Surface.CreateCursorWrapper(),
            Surface.CreateBarCursor(),
            Surface.CreateBeatCursor(),
            Surface.CreateSelectionWrapper()
        );
    }

    /// <inheritdoc />
    public override void RemoveHighlights()
    {
        // Partials are images: there are no elements to highlight.
    }

    /// <inheritdoc />
    public override void HighlightElements(string groupId, double masterBarIndex)
    {
        // Partials are images: there are no elements to highlight.
    }

    /// <inheritdoc />
    public override IContainer CreateSelectionElement()
    {
        return Surface.CreateSelectionElement();
    }

    /// <inheritdoc />
    public override IContainer GetScrollContainer()
    {
        return RootContainer;
    }

    /// <inheritdoc />
    public override Bounds GetOffset(IContainer? scrollElement, IContainer container)
    {
        if (scrollElement == null)
        {
            return new Bounds { X = 0, Y = 0, W = container.Width, H = container.Height };
        }

        // the score starts after the content padding of the scrollable area
        var root = Surface.RootContainer;
        return new Bounds { X = root.ContentLeft, Y = root.ContentTop, W = container.Width, H = container.Height };
    }

    private static int ScrollDuration(double speed)
    {
        return speed < 10 ? 0 : (int)speed;
    }

    /// <inheritdoc />
    public override void ScrollToX(IContainer scrollElement, double offset, double speed)
    {
        RunOnUiThread(() => Surface.Port?.ScrollToX((int)(offset * Surface.Scale), ScrollDuration(speed)));
    }

    /// <inheritdoc />
    public override void ScrollToY(IContainer scrollElement, double offset, double speed)
    {
        RunOnUiThread(() => Surface.Port?.ScrollToY((int)(offset * Surface.Scale), ScrollDuration(speed)));
    }

    /// <inheritdoc />
    public override void StopScrolling(IContainer scrollElement)
    {
        RunOnUiThread(() => Surface.Port?.StopScrolling());
    }

    /// <inheritdoc />
    public override void SetCanvasOverflow(IContainer canvasElement, double overflow, bool isVertical)
    {
        RunOnUiThread(() => Surface.RenderSurface.SetOverflow(overflow, isVertical));
    }
}
