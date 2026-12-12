using System;
using System.Diagnostics;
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

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// The services of the API objects of the .NET controls: render and synthesizer threads replying on the UI
/// thread, the players and the audio device, the default sound font and the loading of scores.
/// </summary>
/// <remarks>
/// The facade is created on the UI thread of its API object. Controls derive from it to provide the default sound
/// font, the audio device, the backing-track player and their URI schemes and assets (see <see cref="Load"/>).
/// </remarks>
/// <typeparam name="TSettings">The settings type of the API object.</typeparam>
internal class ManagedPlatformFacade<TSettings> : IPlatformFacade<TSettings>
{
    private static readonly double StopwatchMillisecondsPerTick = 1000.0 / Stopwatch.Frequency;

    private readonly Action<Action> _post;
    private readonly int _uiThreadId;
    private ManagedSynthPlayerOutputFactory? _synthOutputs;
    private CancellationTokenSource? _pendingRead;
    private HttpClient? _http;

    /// <param name="post">Runs an action on the UI thread, asynchronously and in order. Without one, actions are
    /// posted to the <see cref="SynchronizationContext"/> current at construction.</param>
    public ManagedPlatformFacade(Action<Action>? post = null)
    {
        _post = post ?? AlphaTab.Synth.AlphaSynth.CurrentContextPost();
        _uiThreadId = Thread.CurrentThread.ManagedThreadId;
    }

    protected AlphaTabApiBase<TSettings> Api { get; private set; } = null!;

    /// <summary>Applies the source and the track selection of the controls displaying the API object.</summary>
    internal SourceApplier<TSettings> Sources { get; private set; } = null!;

    /// <summary>
    /// Whether the hosts of the API object draw images only, as every alphaTab control does: the API object then
    /// rejects the SVG engine on creation and reports a later switch to it through the <c>Error</c> event.
    /// </summary>
    internal virtual bool DrawsImagesOnly => false;

    /// <summary>The scheduler reading and parsing URI and asset loads; replaced by tests.</summary>
    internal TaskScheduler LoadScheduler { get; set; } = TaskScheduler.Default;

    /// <exception cref="NotSupportedException"><see cref="DrawsImagesOnly"/> is set and the settings select the
    /// SVG engine.</exception>
    public virtual void Initialize(AlphaTabApiBase<TSettings> api)
    {
        if (DrawsImagesOnly)
        {
            ControlDefaults.RejectUnsupportedEngine(api.Settings);
            api.SettingsUpdated.On(() =>
            {
                if (!ControlDefaults.IsSupportedEngine(api.Settings))
                {
                    api.OnError(new AlphaTabError(AlphaTabErrorType.General, ControlDefaults.SvgEngineMessage));
                }
            });
        }

        Api = api;
        Sources = new SourceApplier<TSettings>(api);
        api.State.BindPlayer(api);
        // another score displayed by any means supersedes a pending read
        api.ScoreLoaded.On(_ => CancelPendingRead());
    }

    public virtual void Destroy()
    {
        CancelPendingRead();
        _http?.Dispose();
        _http = null;
    }

    public bool AreWorkersSupported => true;
    public bool CanRender => true;
    public IEventEmitter CanRenderChanged { get; } = new EventEmitter();
    public double ResizeThrottle => 25;

    public virtual bool IsUiThread => Thread.CurrentThread.ManagedThreadId == _uiThreadId;

    public void PostToUi(Action action)
    {
        _post(action);
    }

    public void BeginInvoke(Action action)
    {
        // post to the own event loop if running inside a worker
        var renderWorker = ManagedThreadAlphaTabRendererWorker.CurrentThreadWorker;
        if (renderWorker != null)
        {
            renderWorker.PostToWorker(action);
            return;
        }

        _post(action);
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
                    _post(() =>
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

    public double Now()
    {
        return Stopwatch.GetTimestamp() * StopwatchMillisecondsPerTick;
    }

    public void DiscardRenderResult(RenderFinishedEventArgs result)
    {
        (result.RenderResult as IDisposable)?.Dispose();
        result.RenderResult = null;
    }

    public InitialSource? InitialSource()
    {
        return null;
    }

    public void TriggerEvent(string name, object? details, object? nativeEvent = null)
    {
        // .NET code receives the events through the emitters of the API object.
    }

    public IScoreRenderer CreateWorkerRenderer()
    {
        var worker = new ManagedThreadAlphaTabRendererWorker(_post);
        return new AlphaTabWorkerScoreRenderer(Api.Settings, worker, Api.Surface.RenderScale);
    }

    /// <summary>The default sound font of the players; none by default.</summary>
    protected virtual Stream? OpenDefaultSoundFont()
    {
        return null;
    }

    public IAlphaSynth CreateWorkerPlayer()
    {
        var player = AlphaTab.Synth.AlphaSynth.CreateWithAudioDevice(Api.Settings, OpenSynthAudioDevice, _post);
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

        return ReadAll(sf);
    }

    public IAudioExporterWorker CreateWorkerAudioExporter(IAlphaSynth? synth)
    {
        return SynthPlayerFactory.CreateAudioExporter(SynthOutputs, synth);
    }

    /// <summary>The player of <see cref="PlayerMode.EnabledBackingTrack"/>; none by default.</summary>
    public virtual IAlphaSynth? CreateBackingTrackPlayer()
    {
        return null;
    }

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
        return MediaPlayerSoundFont.LoadWhenReady(player, Api.Settings, _post, ReadDefaultSoundFont);
    }

    /// <summary>
    /// The outputs of the players and audio exporters: synthesis threads replying on the UI thread,
    /// synthesized playback on the device of <see cref="OpenSynthAudioDevice"/>.
    /// </summary>
    internal ISynthPlayerOutputFactory SynthOutputs =>
        _synthOutputs ??= new ManagedSynthPlayerOutputFactory(_post, OpenSynthAudioDevice);

    /// <summary>
    /// Opens the audio device of a synthesized player, pulling interleaved stereo frames from
    /// <paramref name="sink"/> at <paramref name="sampleRate"/> (Hz). Called once per player, on the
    /// thread creating it. Without a device (the default) the player renders but nothing plays.
    /// </summary>
    protected virtual ISynthAudioDevice? OpenSynthAudioDevice(SpscAudioSink sink, int sampleRate)
    {
        return null;
    }

    /// <summary>
    /// Loads a score from <paramref name="data"/>: a <see cref="Score"/>, a <see cref="Uint8Array"/> or
    /// <c>byte[]</c>, a <see cref="Stream"/>, a function opening a stream (<see cref="AlphaTabSource.FromStream"/>),
    /// a <see cref="Uri"/>, a string holding a URI or a rooted file path, or an <see cref="AlphaTabSource"/>.
    /// </summary>
    /// <remarks>
    /// Scores, bytes, streams and alphaTex are parsed before this method returns. URIs and assets are read and parsed on the
    /// <see cref="LoadScheduler"/>, and <paramref name="success"/> or <paramref name="error"/> is posted to the UI
    /// thread. A later load, and another score displayed by any means, cancels a pending read.
    /// </remarks>
    /// <returns>Whether <paramref name="data"/> is supported and the load started.</returns>
    public bool Load(object? data, Action<Score> success, Action<Error> error)
    {
        switch (data)
        {
            case Score score:
                CancelPendingRead();
                success(score);
                return true;
            case Uint8Array bytes:
                CancelPendingRead();
                success(ScoreLoader.LoadScoreFromBytes(bytes, Api.Settings));
                return true;
            case byte[] bytes:
                CancelPendingRead();
                success(ScoreLoader.LoadScoreFromBytes(new Uint8Array(bytes), Api.Settings));
                return true;
            case Stream stream:
                CancelPendingRead();
                success(ScoreLoader.LoadScoreFromBytes(ReadAll(stream), Api.Settings));
                return true;
            case Func<Stream> open:
            {
                CancelPendingRead();
                using var stream = open();
                success(ScoreLoader.LoadScoreFromBytes(ReadAll(stream), Api.Settings));
                return true;
            }
            case Uri uri:
                return LoadDeferred(ResolveUri(uri), success, error);
            case string text:
                var parsed = ParseUri(text);
                return parsed != null && LoadDeferred(ResolveUri(parsed), success, error);
            case AlphaTabSource source:
                return LoadSource(source, success, error);
            default:
                return false;
        }
    }

    private bool LoadSource(AlphaTabSource source, Action<Score> success, Action<Error> error)
    {
        switch (source.Kind)
        {
            case AlphaTabSourceKind.Asset:
                return source.Value is string path && LoadDeferred(ResolveAsset(path), success, error);
            case AlphaTabSourceKind.Tex:
                CancelPendingRead();
                success(ScoreLoader.LoadAlphaTex((string)source.Value!, Api.Settings));
                return true;
            default:
                return source.Value is not AlphaTabSource && Load(source.Value, success, error);
        }
    }

    /// <summary>
    /// Returns a function opening the data behind <paramref name="uri"/>, or <c>null</c> when the URI is
    /// not supported. The function runs on the thread pool; the returned stream is read once and
    /// disposed.
    /// </summary>
    /// <remarks>
    /// Absolute <c>file:</c>, <c>http:</c> and <c>https:</c> URIs are supported. Hosts override this to add
    /// their own schemes and relative URIs, and call the base implementation for all others.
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

    private void CancelPendingRead()
    {
        var pending = _pendingRead;
        if (pending != null)
        {
            _pendingRead = null;
            pending.Cancel();
            pending.Dispose();
        }
    }

    private bool LoadDeferred(Func<CancellationToken, Task<Stream>>? open, Action<Score> success,
        Action<Error> error)
    {
        if (open == null)
        {
            return false;
        }

        CancelPendingRead();
        var pending = new CancellationTokenSource();
        _pendingRead = pending;
        var token = pending.Token;
        var settings = Api.Settings;

        void Complete(Action apply)
        {
            _post(() =>
            {
                if (token.IsCancellationRequested)
                {
                    return;
                }

                _pendingRead = null;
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

    /// <summary>An absolute URI, a rooted file path, or else a relative URI.</summary>
    private static Uri? ParseUri(string text)
    {
        if (Uri.TryCreate(text, UriKind.Absolute, out var uri))
        {
            return uri;
        }

        if (Path.IsPathRooted(text))
        {
            return new Uri(Path.GetFullPath(text));
        }

        return Uri.TryCreate(text, UriKind.Relative, out var relative) ? relative : null;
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
            case Uint8Array bytes:
                Api.Player.LoadSoundFont(bytes, append);
                return true;
            case byte[] bytes:
                Api.Player.LoadSoundFont(new Uint8Array(bytes), append);
                return true;
            case Stream stream:
                Api.Player.LoadSoundFont(ReadAll(stream), append);
                return true;
            default:
                return false;
        }
    }
}
