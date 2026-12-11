using System;
using System.Collections.Concurrent;
using System.IO;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Synth;
using AlphaTab.Synth.Player;
using AlphaTab.Importer;
using AlphaTab.Model;
using AlphaTab.Platform.Worker;
using AlphaTab.Rendering;
using AlphaTab.Rendering.Utils;

namespace AlphaTab.Platform.CSharp;

public abstract class ManagedUiFacade<TSettings> : IUiFacade<TSettings>
    where TSettings : class
{
    protected ConcurrentQueue<Counter> TotalResultCount { get; private set; } = null!;

    protected class Counter
    {
        public int Count;
    }

    public double ResizeThrottle => 25;
    public bool AreWorkersSupported => true;
    public bool CanRender => true;

    private ManagedSynthPlayerOutputFactory? _synthOutputs;

    protected AlphaTabApiBase<TSettings> Api { get; private set; } = null!;
    protected TSettings SettingsContainer { get; private set; } = null!;

    public virtual void Initialize(AlphaTabApiBase<TSettings> api, TSettings settings)
    {
        InitializeApi(api);
        SettingsContainer = settings;
        TotalResultCount = new ConcurrentQueue<Counter>();
    }

    /// <summary>Connects the facade to <paramref name="api"/> without keeping its settings container.</summary>
    private protected void InitializeApi(AlphaTabApiBase<TSettings> api)
    {
        Api = api;
        // A score displayed by any means (Tex, RenderScore, a load) supersedes a pending load.
        api.ScoreLoaded.On(_ => CancelPendingLoad());
    }

    public abstract void StopScrolling(IContainer scrollElement);

    public abstract void SetCanvasOverflow(IContainer canvasElement, double overflow,
        bool isVertical);

    public IScoreRenderer CreateWorkerRenderer()
    {
        var worker = new ManagedThreadAlphaTabRendererWorker(PostToUIThread);
        return new AlphaTabWorkerScoreRenderer<TSettings>(Api, worker);
    }

    protected abstract void PostToUIThread(Action action);

    protected abstract Stream? OpenDefaultSoundFont();

    public IAlphaSynth CreateWorkerPlayer()
    {
        var player = AlphaTab.Synth.AlphaSynth.CreateWithAudioDevice(Api.Settings, OpenSynthAudioDevice,
            PostToUIThread);
        player.Ready.On(() =>
        {
            var soundFont = ReadDefaultSoundFont();
            if (soundFont != null)
            {
                player.LoadSoundFont(soundFont, false);
            }
        });
        return player;
    }

    private Uint8Array? ReadDefaultSoundFont()
    {
        using var sf = OpenDefaultSoundFont();
        if (sf == null)
        {
            return null;
        }

        using var ms = new MemoryStream();
        sf.CopyTo(ms);
        return new Uint8Array(ms.ToArray());
    }

    public IAudioExporterWorker CreateWorkerAudioExporter(IAlphaSynth? synth)
    {
        return SynthPlayerFactory.CreateAudioExporter(SynthOutputs, synth);
    }

    public abstract IAlphaSynth? CreateBackingTrackPlayer();

    /// <summary>
    /// A player following the clock of <paramref name="output"/>. When an output implementing
    /// <see cref="IBackingTrackMediaEnd"/> ends its media, the song finishes or the player stops. When the
    /// player mode plays the song with the synthesizer, the player gets the default sound font once it is ready.
    /// </summary>
    internal IAlphaSynth CreateBackingTrackPlayer(IBackingTrackSynthOutput output)
    {
        return WithDefaultSoundFont(SynthPlayerFactory.CreateExternalPlayer(SynthOutputs, output,
            Api.Settings, (output as IBackingTrackMediaEnd)?.MediaEnded));
    }

    public virtual IAlphaSynth? CreateExternalMediaPlayer()
    {
        return WithDefaultSoundFont(SynthPlayerFactory.CreateExternalPlayer(SynthOutputs,
            new ExternalMediaSynthOutput(), Api.Settings));
    }

    private IAlphaSynth WithDefaultSoundFont(IAlphaSynth player)
    {
        return MediaPlayerSoundFont.LoadWhenReady(player, Api.Settings, PostToUIThread,
            ReadDefaultSoundFont);
    }

    /// <summary>
    /// The outputs of the players and audio exporters: synthesis threads replying on the UI thread,
    /// synthesized playback on the device of <see cref="OpenSynthAudioDevice"/>.
    /// </summary>
    internal ISynthPlayerOutputFactory SynthOutputs =>
        _synthOutputs ??= new ManagedSynthPlayerOutputFactory(PostToUIThread, OpenSynthAudioDevice);

    /// <summary>
    /// Opens the audio device of a synthesized player, pulling interleaved stereo frames from
    /// <paramref name="sink"/> at <paramref name="sampleRate"/> (Hz). Called once per player, on the
    /// thread creating it. Without a device (the default) the player renders but nothing plays.
    /// </summary>
    protected virtual ISynthAudioDevice? OpenSynthAudioDevice(SpscAudioSink sink, int sampleRate)
    {
        return null;
    }

    public abstract IContainer RootContainer { get; }
    public IEventEmitter CanRenderChanged { get; } = new EventEmitter();
    public abstract IEventEmitter RootContainerBecameVisible { get; }
    public abstract void Destroy();
    public abstract IContainer CreateCanvasElement();

    public abstract void TriggerEvent(IContainer container, string eventName,
        object? details = null, IMouseEventArgs? originalEvent = null);

    public virtual void InitialRender()
    {
        Api.Renderer.PreRender.On(_ => { TotalResultCount.Enqueue(new Counter()); });

        RootContainerBecameVisible.On(() =>
        {
            // rendering was possibly delayed due to invisible element
            // in this case we need the correct width for autosize
            Api.Renderer.Width = (int)RootContainer.Width;
            Api.Renderer.UpdateSettings(Api.Settings);

            RenderTracks();
        });
    }

    protected abstract void RenderTracks();

    public abstract void BeginAppendRenderResults(RenderFinishedEventArgs? renderResults);
    public abstract void BeginUpdateRenderResults(RenderFinishedEventArgs? renderResults);
    public abstract void DestroyCursors();
    public abstract Cursors? CreateCursors();

    public void BeginInvoke(Action action)
    {
        // post to "own" event loop if running inside worker
        var renderWorker = ManagedThreadAlphaTabRendererWorker.CurrentThreadWorker;
        if (renderWorker != null)
        {
            renderWorker.PostToWorker(action);
            return;
        }

        // not in worker -> run on main
        PostToUIThread(action);
    }

    public Action Throttle(Action action, double delay)
    {
        CancellationTokenSource? pending = null;
        return () =>
        {
            if (pending != null)
            {
                pending.Cancel();
                pending.Dispose();
            }

            pending = new CancellationTokenSource();
            var token = pending.Token;
            Task.Run(async () =>
                {
                    await Task.Delay((int)delay, token);
                    PostToUIThread(() =>
                    {
                        if (!token.IsCancellationRequested)
                        {
                            action();
                        }
                    });
                },
                token);
        };
    }

    public abstract void RemoveHighlights();
    public abstract void HighlightElements(string groupId, double masterBarIndex);
    public abstract IContainer? CreateSelectionElement();
    public abstract IContainer GetScrollContainer();
    public abstract Bounds GetOffset(IContainer? scrollElement, IContainer container);
    public abstract void ScrollToY(IContainer scrollElement, double offset, double speed);
    public abstract void ScrollToX(IContainer scrollElement, double offset, double speed);

    private int _loadGeneration;
    private CancellationTokenSource? _pendingLoad;
    private HttpClient? _http;

    /// <summary>The scheduler reading and parsing URI and asset loads; replaced by tests.</summary>
    internal TaskScheduler LoadScheduler { get; set; } = TaskScheduler.Default;

    /// <summary>Counts the loads; a finished load only applies if no later one started.</summary>
    internal int LoadGeneration => _loadGeneration;

    /// <summary>Whether a load read on the <see cref="LoadScheduler"/> is still running.</summary>
    internal bool IsLoadPending => _pendingLoad != null;

    /// <summary>
    /// Loads a score from <paramref name="data"/>: a <see cref="Score"/>, a <c>byte[]</c>, a
    /// <see cref="Stream"/>, a <see cref="Uri"/> or a string holding an absolute URI or a rooted file
    /// path, or an <see cref="AlphaTabSource"/>.
    /// </summary>
    /// <remarks>
    /// Scores, bytes, streams and alphaTex are parsed before this method returns. URIs and assets are
    /// read and parsed on the thread pool, and <paramref name="success"/> or <paramref name="error"/>
    /// is posted to the UI thread. Every load, and every score displayed otherwise, supersedes a pending
    /// load: it is cancelled and its result is dropped.
    /// </remarks>
    /// <returns>Whether <paramref name="data"/> is supported and the load started.</returns>
    public bool Load(object? data, Action<Score> success, Action<Error> error)
    {
        switch (data)
        {
            case Score score:
                CancelPendingLoad();
                success(score);
                return true;
            case byte[] b:
                CancelPendingLoad();
                success(ScoreLoader.LoadScoreFromBytes(new Uint8Array(b), Api.Settings));
                return true;
            case Stream s:
                CancelPendingLoad();
                success(ScoreLoader.LoadScoreFromBytes(ReadAll(s), Api.Settings));
                return true;
            case Uri uri:
                return LoadDeferred(ResolveUri(uri), success, error);
            case string text:
                var parsed = ParseUriOrPath(text);
                return parsed != null && LoadDeferred(ResolveUri(parsed), success, error);
            case AlphaTabSource source:
                return LoadSource(source, success, error);
            default:
                return false;
        }
    }

    private bool LoadSource(AlphaTabSource source, Action<Score> success, Action<Error> error)
    {
        switch (source)
        {
            case AlphaTabSource.Uri uri:
                return LoadDeferred(ResolveUri(uri.Value), success, error);
            case AlphaTabSource.Asset asset:
                return LoadDeferred(ResolveAsset(asset.Path), success, error);
            case AlphaTabSource.Bytes bytes:
                return Load(bytes.Data, success, error);
            case AlphaTabSource.Score score:
                return Load(score.Value, success, error);
            case AlphaTabSource.Tex tex:
                CancelPendingLoad();
                success(ScoreLoader.LoadAlphaTex(tex.Text, Api.Settings));
                return true;
            case AlphaTabSource.Stream stream:
            {
                using var s = stream.Open();
                return Load(s, success, error);
            }
            default:
                return false;
        }
    }

    /// <summary>
    /// Returns a function opening the data behind <paramref name="uri"/>, or <c>null</c> when the URI is
    /// not supported. The function runs on the thread pool; the returned stream is read once and
    /// disposed.
    /// </summary>
    /// <remarks>
    /// Absolute <c>file:</c>, <c>http:</c> and <c>https:</c> URIs are supported. Hosts override this to add
    /// their own schemes and call the base implementation for all others.
    /// </remarks>
    protected virtual Func<CancellationToken, Task<Stream>>? ResolveUri(Uri uri)
    {
        if (!uri.IsAbsoluteUri)
        {
            return null;
        }

        switch (uri.Scheme)
        {
            case "file":
                var path = uri.LocalPath;
                return _ => Task.FromResult<Stream>(File.OpenRead(path));
            case "http":
            case "https":
                var http = _http ??= new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
                return token => Download(http, uri, token);
            default:
                return null;
        }
    }

    /// <summary>
    /// Returns a function opening the app asset at <paramref name="path"/>, or <c>null</c> when the host
    /// has no assets (the default). The function runs on the thread pool; the returned stream is read
    /// once and disposed.
    /// </summary>
    protected virtual Func<CancellationToken, Task<Stream>>? ResolveAsset(string path)
    {
        return null;
    }

    /// <summary>Cancels a pending load and drops its result; later loads are not affected.</summary>
    private protected void CancelPendingLoad()
    {
        _loadGeneration++;
        var pending = _pendingLoad;
        if (pending != null)
        {
            _pendingLoad = null;
            pending.Cancel();
            pending.Dispose();
        }
    }

    /// <summary>Cancels a pending load and frees the resources of loading.</summary>
    private protected void DestroyLoads()
    {
        CancelPendingLoad();
        _http?.Dispose();
        _http = null;
    }

    private bool LoadDeferred(Func<CancellationToken, Task<Stream>>? open, Action<Score> success,
        Action<Error> error)
    {
        if (open == null)
        {
            return false;
        }

        CancelPendingLoad();
        var generation = _loadGeneration;
        var pending = new CancellationTokenSource();
        _pendingLoad = pending;
        var token = pending.Token;
        var settings = Api.Settings;

        void Complete(Action apply)
        {
            PostToUIThread(() =>
            {
                if (generation != _loadGeneration)
                {
                    return;
                }

                _pendingLoad = null;
                pending.Dispose();
                apply();
            });
        }

        Task.Factory.StartNew(async () =>
        {
            Score score;
            try
            {
                Uint8Array data;
                using (var stream = await open(token))
                {
                    data = ReadAll(stream);
                }

                token.ThrowIfCancellationRequested();
                score = ScoreLoader.LoadScoreFromBytes(data, settings);
            }
            catch (OperationCanceledException) when (token.IsCancellationRequested)
            {
                return;
            }
            catch (Exception e)
            {
                Complete(() => error(e));
                return;
            }

            Complete(() => success(score));
        }, token, TaskCreationOptions.DenyChildAttach, LoadScheduler);
        return true;
    }

    private static async Task<Stream> Download(HttpClient http, Uri uri, CancellationToken token)
    {
        using var response = await http.GetAsync(uri, token);
        response.EnsureSuccessStatusCode();
        return new MemoryStream(await response.Content.ReadAsByteArrayAsync());
    }

    private static Uri? ParseUriOrPath(string text)
    {
        if (Uri.TryCreate(text, UriKind.Absolute, out var uri))
        {
            return uri;
        }

        return Path.IsPathRooted(text) ? new Uri(Path.GetFullPath(text)) : null;
    }

    private static Uint8Array ReadAll(Stream stream)
    {
        using var ms = new MemoryStream();
        stream.CopyTo(ms);
        return new Uint8Array(ms.ToArray());
    }

    public bool LoadSoundFont(object? data, bool append)
    {
        switch (data)
        {
            case byte[] bytes:
                Api.Player.LoadSoundFont(new Uint8Array(bytes), append);
                return true;
            case Stream stream:
            {
                using var ms = new MemoryStream();
                stream.CopyTo(ms);
                Api.Player.LoadSoundFont(new Uint8Array(ms.ToArray()), append);

                return true;
            }
            default:
                return false;
        }
    }
}
