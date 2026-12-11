using System;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.AlphaSynth.Platform.Linux;
using AlphaTab.AlphaSynth.Platform.Windows;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;
using Avalonia.Platform;
using Avalonia.Threading;

namespace AlphaTab.Avalonia;

/// <summary>
/// The facade of <see cref="AlphaTabApi"/>: posts to the dispatcher of the creating thread, plays
/// through WASAPI (Windows) or ALSA (Linux), embeds the default SoundFont and reads <c>avares:</c>
/// URIs and app assets.
/// </summary>
internal sealed class AvaloniaUiFacade : HostedUiFacade<Settings>
{
    private const string DefaultSoundFontResource = "AlphaTab.Avalonia.default.sf3";

    private readonly Func<SpscAudioSink, int, ISynthAudioDevice?>? _openAudioDevice;

    public AvaloniaUiFacade(Func<SpscAudioSink, int, ISynthAudioDevice?>? openAudioDevice)
        : base(s => s, new AvaloniaImageAdapter(), DispatcherPost(Dispatcher.CurrentDispatcher))
    {
        _openAudioDevice = openAudioDevice;
    }

    internal override bool DrawsImagesOnly => true;

    private static Action<Action> DispatcherPost(Dispatcher dispatcher)
    {
        return action => dispatcher.Post(action, DispatcherPriority.Normal);
    }

    protected override Stream? OpenDefaultSoundFont()
    {
        return typeof(AvaloniaUiFacade).Assembly.GetManifestResourceStream(DefaultSoundFontResource);
    }

    protected override ISynthAudioDevice? OpenSynthAudioDevice(SpscAudioSink sink, int sampleRate)
    {
        if (_openAudioDevice != null)
        {
            return _openAudioDevice(sink, sampleRate);
        }

        try
        {
            if (OperatingSystem.IsWindows())
            {
                return WasapiSynthDevice.Open(sink, sampleRate);
            }

            if (OperatingSystem.IsLinux())
            {
                return AlsaSynthDevice.Open(sink, sampleRate);
            }
        }
        catch (Exception e)
        {
            ReportNoAudioDevice(e);
            return new SilentSynthDevice(sink, sampleRate);
        }

        ReportNoAudioDevice(null);
        return new SilentSynthDevice(sink, sampleRate);
    }

    public override IAlphaSynth? CreateBackingTrackPlayer()
    {
        IWavePlayerBackend backend;
        if (OperatingSystem.IsWindows())
        {
            backend = new WasapiWavePlayerBackend();
        }
        else if (OperatingSystem.IsLinux())
        {
            backend = new AlsaWavePlayerBackend();
        }
        else
        {
            ReportNoAudioDevice(null);
            return null;
        }

        return CreateBackingTrackPlayer(new WavePlayerBackingTrackOutput(backend, PostToUIThread, Api.OnError));
    }

    /// <summary>The player runs without sound; the error says why and how to add a device.</summary>
    private void ReportNoAudioDevice(Exception? cause)
    {
        var message = cause == null
            ? "No audio device: AlphaTab.Avalonia has no built-in audio output on this platform, the player runs without sound. Create the engine with new AlphaTabApi(settings, openAudioDevice) to play through an ISynthAudioDevice."
            : "No audio device: the audio output could not be opened, the player runs without sound. " + cause.Message;
        PostToUIThread(() => Api.OnError(new AlphaTabError(AlphaTabErrorType.General, message, cause)));
    }

    /// <summary>Reads <c>avares:</c> URIs through the Avalonia asset loader; relative URIs are assets.</summary>
    protected override Func<CancellationToken, Task<Stream>>? ResolveUri(Uri uri)
    {
        if (!uri.IsAbsoluteUri)
        {
            return ResolveAsset(uri.OriginalString);
        }

        if (uri.Scheme == "avares")
        {
            return _ => Task.FromResult(AssetLoader.Open(uri));
        }

        return base.ResolveUri(uri);
    }

    /// <summary>
    /// Resolves the path of an <c>AvaloniaResource</c> in the entry assembly (e.g. <c>Assets/song.gp</c>),
    /// or an absolute <c>avares:</c> URI.
    /// </summary>
    protected override Func<CancellationToken, Task<Stream>>? ResolveAsset(string path)
    {
        Uri uri;
        if (path.StartsWith("avares:", StringComparison.Ordinal))
        {
            uri = new Uri(path);
        }
        else
        {
            var assembly = Assembly.GetEntryAssembly()?.GetName().Name;
            if (assembly == null)
            {
                return null;
            }

            uri = new Uri($"avares://{assembly}/{path.TrimStart('/')}");
        }

        return _ => Task.FromResult(AssetLoader.Open(uri));
    }
}
