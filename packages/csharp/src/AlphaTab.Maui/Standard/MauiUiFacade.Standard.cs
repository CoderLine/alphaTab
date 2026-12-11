using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;

namespace AlphaTab.Maui;

internal sealed partial class MauiUiFacade
{
    private static partial IRenderImageAdapter CreateImageAdapter()
    {
        return new PassThroughImageAdapter();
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

    /// <summary>Keeps the render results as they are; the platform-neutral build draws nothing.</summary>
    private sealed class PassThroughImageAdapter : IRenderImageAdapter
    {
        public object? Create(object renderResult)
        {
            return renderResult;
        }

        public void Release(object image)
        {
            (image as IDisposable)?.Dispose();
        }
    }
}
