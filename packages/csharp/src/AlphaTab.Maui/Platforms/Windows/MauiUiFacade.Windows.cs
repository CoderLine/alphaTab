using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.AlphaSynth.Platform.Windows;
using AlphaTab.Maui.Platforms.Windows;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;

namespace AlphaTab.Maui;

internal sealed partial class MauiUiFacade
{
    private static partial IRenderImageAdapter CreateImageAdapter()
    {
        return new WriteableBitmapAdapter();
    }

    /// <summary>The WASAPI default device; without a playback device the player renders unheard.</summary>
    private partial ISynthAudioDevice? OpenPlatformAudioDevice(SpscAudioSink sink, int sampleRate)
    {
        try
        {
            return WasapiSynthDevice.Open(sink, sampleRate);
        }
        catch (COMException e)
        {
            Logger.Warning("Player", $"No WASAPI playback device, playback stays silent: {e.Message}");
            return null;
        }
    }

    private partial IBackingTrackSynthOutput? CreateBackingTrackOutput()
    {
        return new WavePlayerBackingTrackOutput(new WasapiWavePlayerBackend(), PostToUIThread, e => Api.OnError(e));
    }

    private partial Func<CancellationToken, Task<Stream>>? ResolvePlatformUri(Uri uri)
    {
        return null;
    }
}
