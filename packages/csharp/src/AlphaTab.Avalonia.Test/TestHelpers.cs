using System;
using System.Collections.Generic;
using System.Linq;
using Avalonia.Controls;
using Avalonia.Headless;
using Avalonia.Media.Imaging;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;

namespace AlphaTab.Avalonia.Test;

internal static class TestHelpers
{
    /// <summary>A score of many systems in page layout, taller than the test windows.</summary>
    public static readonly string LongTex = "\\title \"Avalonia\" . " +
                                            string.Join(" | ", Enumerable.Repeat("C4.4 D4.4 E4.4 F4.4", 160));

    public static readonly string ShortTex = "\\title \"Short\" . C4.4 D4.4 E4.4 F4.4 | G4.4 A4.4 B4.4 C5.4";

    /// <summary>Settings without a player, so no audio device is opened.</summary>
    public static Settings SilentSettings()
    {
        var settings = new Settings();
        settings.Player.PlayerMode = PlayerMode.Disabled;
        settings.Display.LayoutMode = LayoutMode.Page;
        return settings;
    }

    public static Window ShowWindow(Control content, double width = 800, double height = 600)
    {
        var window = new Window { Width = width, Height = height, Content = content };
        window.Show();
        return window;
    }

    public static int VisibleImageCount(AlphaTabApi api)
    {
        var count = 0;
        api.Surface.RenderSurface.ForEachVisibleImage((_, _) => count++);
        return count;
    }

    public static void WaitForPartials(AlphaTabApi api, string what = "rendered partials")
    {
        HeadlessSession.PumpUntil(() => VisibleImageCount(api) > 0, what);
    }

    /// <summary>The pixels of a captured frame as BGRA or RGBA bytes with their layout.</summary>
    public static Frame Capture(TopLevel topLevel)
    {
        using var bitmap = topLevel.CaptureRenderedFrame()!;
        using var buffer = bitmap.Lock();
        var bytes = new byte[buffer.RowBytes * buffer.Size.Height];
        System.Runtime.InteropServices.Marshal.Copy(buffer.Address, bytes, 0, bytes.Length);
        var isBgra = buffer.Format == global::Avalonia.Platform.PixelFormat.Bgra8888;
        return new Frame(bytes, buffer.Size.Width, buffer.Size.Height, buffer.RowBytes, isBgra);
    }

    internal sealed class Frame
    {
        private readonly byte[] _bytes;
        private readonly int _rowBytes;
        private readonly bool _isBgra;

        public Frame(byte[] bytes, int width, int height, int rowBytes, bool isBgra)
        {
            _bytes = bytes;
            Width = width;
            Height = height;
            _rowBytes = rowBytes;
            _isBgra = isBgra;
        }

        public int Width { get; }
        public int Height { get; }

        public (byte R, byte G, byte B, byte A) Pixel(int x, int y)
        {
            var i = y * _rowBytes + x * 4;
            return _isBgra
                ? (_bytes[i + 2], _bytes[i + 1], _bytes[i], _bytes[i + 3])
                : (_bytes[i], _bytes[i + 1], _bytes[i + 2], _bytes[i + 3]);
        }

        /// <summary>Pixels drawn dark enough to be notation (on the white window background).</summary>
        public int DarkPixelCount()
        {
            var count = 0;
            for (var y = 0; y < Height; y++)
            {
                for (var x = 0; x < Width; x++)
                {
                    var p = Pixel(x, y);
                    if (p.A > 0 && p.R < 100 && p.G < 100 && p.B < 100)
                    {
                        count++;
                    }
                }
            }

            return count;
        }

        /// <summary>The mean x of the pixels matching <paramref name="match"/>, or null when none does.</summary>
        public double? MeanX(Func<(byte R, byte G, byte B, byte A), bool> match)
        {
            long sum = 0;
            var count = 0;
            for (var y = 0; y < Height; y++)
            {
                for (var x = 0; x < Width; x++)
                {
                    if (match(Pixel(x, y)))
                    {
                        sum += x;
                        count++;
                    }
                }
            }

            return count == 0 ? null : sum / (double)count;
        }
    }

    /// <summary>A device without hardware: pulls the ring in real time, as an audio callback would.</summary>
    internal sealed class HeadlessDevice : ISynthAudioDevice
    {
        private readonly HeadlessAudioOutput _output;

        public HeadlessDevice(SpscAudioSink sink, int sampleRate)
        {
            _output = new HeadlessAudioOutput(sink, sampleRate, 512);
            _output.Start();
        }

        public System.Threading.Tasks.Task<IList<ISynthOutputDevice>> EnumerateOutputDevices()
        {
            return System.Threading.Tasks.Task.FromResult<IList<ISynthOutputDevice>>(new List<ISynthOutputDevice>());
        }

        public System.Threading.Tasks.Task SetOutputDevice(ISynthOutputDevice? device)
        {
            return System.Threading.Tasks.Task.CompletedTask;
        }

        public System.Threading.Tasks.Task<ISynthOutputDevice?> GetOutputDevice()
        {
            return System.Threading.Tasks.Task.FromResult<ISynthOutputDevice?>(null);
        }

        public void Dispose()
        {
            _output.Dispose();
        }
    }
}
