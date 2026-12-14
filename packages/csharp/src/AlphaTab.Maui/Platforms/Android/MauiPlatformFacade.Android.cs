using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Android.Content;
using Android.OS;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Maui.Platforms.Android;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;
using Application = Android.App.Application;

namespace AlphaTab.Maui;

internal sealed partial class MauiPlatformFacade
{
    private const string AssetPrefix = "/android_asset/";

    private AudioFocusHandler? _audioFocus;

    private AudioFocusHandler AudioFocus =>
        _audioFocus ??= new AudioFocusHandler(Application.Context, () => Api.Pause(), () => Api.Play())
        {
            IsEnabled = _handleAudioFocus
        };

    private static readonly global::Android.OS.Handler MainHandler = new(Looper.MainLooper!);

    public override bool IsUiThread => Looper.MyLooper() == Looper.MainLooper;

    private static partial Action<Action>? MainThreadPost()
    {
        return action => MainHandler.Post(action);
    }

    private partial ISynthAudioDevice? OpenPlatformAudioDevice(SpscAudioSink sink, int sampleRate)
    {
        return new AudioTrackSynthDevice(Application.Context, sink, sampleRate);
    }

    private partial IBackingTrackSynthOutput? CreateBackingTrackOutput()
    {
        return new AndroidBackingTrackSynthOutput(Application.Context, BeginInvoke);
    }

    /// <summary><c>content:</c> and <c>android.resource:</c> URIs, and <c>file:///android_asset/</c> files.</summary>
    private partial Func<CancellationToken, Task<Stream>>? ResolvePlatformUri(Uri uri)
    {
        var context = Application.Context;
        switch (uri.Scheme)
        {
            case ContentResolver.SchemeContent:
            case ContentResolver.SchemeAndroidResource:
                var androidUri = global::Android.Net.Uri.Parse(uri.OriginalString)!;
                return _ => Task.FromResult(context.ContentResolver!.OpenInputStream(androidUri) ??
                                            throw new FileNotFoundException($"Could not open {uri}"));
            case "file" when uri.AbsolutePath.StartsWith(AssetPrefix, StringComparison.Ordinal):
                var path = Uri.UnescapeDataString(uri.AbsolutePath.Substring(AssetPrefix.Length));
                return _ => Task.FromResult(context.Assets!.Open(path));
            default:
                return null;
        }
    }

    partial void OnPlayerStateChanged(PlayerState state)
    {
        AudioFocus.OnPlayerStateChanged(state);
    }

    partial void OnHandleAudioFocusChanged()
    {
        if (_audioFocus != null)
        {
            _audioFocus.IsEnabled = _handleAudioFocus;
        }
    }

    partial void ReleasePlatform()
    {
        _audioFocus?.Release();
    }
}
