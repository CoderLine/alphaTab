using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;

namespace AlphaTab.Maui;

internal sealed partial class MauiPlatformFacade
{
    private static partial Action<Action>? MainThreadPost()
    {
        return null;
    }

    private partial ISynthAudioDevice? OpenPlatformAudioDevice(SpscAudioSink sink, int sampleRate)
    {
        return null;
    }

    private partial IBackingTrackSynthOutput? CreateBackingTrackOutput()
    {
        return null;
    }

    private partial Func<CancellationToken, Task<Stream>>? ResolvePlatformUri(Uri uri)
    {
        return null;
    }
}
