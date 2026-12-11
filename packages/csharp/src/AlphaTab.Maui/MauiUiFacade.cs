using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;
using Microsoft.Maui.Storage;

namespace AlphaTab.Maui;

/// <summary>
/// The facade of <see cref="AlphaTabApi"/>: the host layer plus the MAUI sources (app package files,
/// relative URIs) and the audio of the platform head.
/// </summary>
internal sealed partial class MauiUiFacade : HostedUiFacade<Settings>
{
    private bool _handleAudioFocus = true;

    public MauiUiFacade() : this(CreateImageAdapter())
    {
    }

    private MauiUiFacade(IRenderImageAdapter images) : base(s => s, images)
    {
        Images = images;
    }

    internal IRenderImageAdapter Images { get; }

    internal override bool DrawsImagesOnly => true;

    internal bool IsDestroyed { get; private set; }

    public bool HandleAudioFocus
    {
        get => _handleAudioFocus;
        set
        {
            _handleAudioFocus = value;
            OnHandleAudioFocusChanged();
        }
    }

    protected override Stream? OpenDefaultSoundFont()
    {
        return typeof(MauiUiFacade).Assembly.GetManifestResourceStream("AlphaTab.Maui.default.sf3");
    }

    /// <summary>App package files (<c>Resources/Raw</c>, build action MauiAsset).</summary>
    protected override Func<CancellationToken, Task<Stream>>? ResolveAsset(string path)
    {
        return _ => FileSystem.OpenAppPackageFileAsync(path);
    }

    /// <summary>Relative URIs name app package files; the platform adds its own schemes.</summary>
    protected override Func<CancellationToken, Task<Stream>>? ResolveUri(Uri uri)
    {
        if (!uri.IsAbsoluteUri)
        {
            return ResolveAsset(uri.OriginalString);
        }

        return ResolvePlatformUri(uri) ?? base.ResolveUri(uri);
    }

    /// <summary>
    /// The platform's audio output; without one the player runs silently in real time, so positions,
    /// cursors and the song end behave as with a device.
    /// </summary>
    protected override ISynthAudioDevice? OpenSynthAudioDevice(SpscAudioSink sink, int sampleRate)
    {
        return OpenPlatformAudioDevice(sink, sampleRate) ?? new SilentSynthDevice(sink, sampleRate);
    }

    public override IAlphaSynth? CreateBackingTrackPlayer()
    {
        var output = CreateBackingTrackOutput();
        return output == null ? null : CreateBackingTrackPlayer(output);
    }

    public override void InitialRender()
    {
        base.InitialRender();
        Api.PlayerStateChanged.On(e => OnPlayerStateChanged(e.State));
    }

    public override void Destroy()
    {
        IsDestroyed = true;
        ReleasePlatform();
        base.Destroy();
    }

    private static partial IRenderImageAdapter CreateImageAdapter();

    private partial ISynthAudioDevice? OpenPlatformAudioDevice(SpscAudioSink sink, int sampleRate);

    private partial IBackingTrackSynthOutput? CreateBackingTrackOutput();

    private partial Func<CancellationToken, Task<Stream>>? ResolvePlatformUri(Uri uri);

    partial void OnPlayerStateChanged(PlayerState state);

    partial void OnHandleAudioFocusChanged();

    partial void ReleasePlatform();
}
