using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Threading;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab;

/// <summary>
/// The test categories: <see cref="Rendering"/> tests draw offscreen and run without a desktop (session 0
/// over SSH); <see cref="Interactive"/> tests need a desktop for frame callbacks and real input.
/// </summary>
internal static class Category
{
    public const string Rendering = "Rendering";
    public const string Interactive = "Interactive";
}

internal static class TestScores
{
    /// <summary>A single-track score of 40 bars: several systems, so several partials.</summary>
    public static readonly string Tex = "\\title \"Windows\" \\artist \"alphaTab\" . " +
                                        string.Join(" | ", Enumerable.Repeat("C4.4 D4.4 E4.4 F4.4", 40));

    /// <summary>A score with two tracks.</summary>
    public const string TwoTracks = "\\title \"Two\" . \\track \"A\" C4.4 D4.4 E4.4 F4.4 | G4.1 " +
                                    "\\track \"B\" C3.4 D3.4 E3.4 F3.4 | G3.1";
}

internal static class TestFiles
{
    /// <summary>A file of <c>packages/alphatab/test-data</c>, found from the test binaries upwards.</summary>
    public static string Path(string relative)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            var candidate = System.IO.Path.Combine(dir.FullName, "packages", "alphatab", "test-data", relative);
            if (File.Exists(candidate))
            {
                return candidate;
            }

            dir = dir.Parent;
        }

        throw new FileNotFoundException($"test-data/{relative} not found above {AppContext.BaseDirectory}");
    }
}

internal static class Ui
{
    /// <summary>Runs the WPF dispatcher until <paramref name="condition"/> holds; fails after the timeout.</summary>
    public static void PumpWpf(Func<bool> condition, string what, int timeoutMs = 30000,
        Func<string>? describe = null)
    {
        var watch = Stopwatch.StartNew();
        while (!condition())
        {
            if (watch.ElapsedMilliseconds > timeoutMs)
            {
                Assert.Fail($"Timeout after {timeoutMs} ms waiting for {what} {describe?.Invoke()}");
            }

            PumpWpfFor(10);
        }
    }

    /// <summary>Runs the WPF dispatcher for <paramref name="milliseconds"/>.</summary>
    public static void PumpWpfFor(int milliseconds)
    {
        var frame = new DispatcherFrame();
        var timer = new DispatcherTimer(DispatcherPriority.Background)
        {
            Interval = TimeSpan.FromMilliseconds(milliseconds)
        };
        timer.Tick += (_, _) =>
        {
            timer.Stop();
            frame.Continue = false;
        };
        timer.Start();
        Dispatcher.PushFrame(frame);
    }

    /// <summary>Runs the WinForms message loop until <paramref name="condition"/> holds; fails after the timeout.</summary>
    public static void PumpForms(Func<bool> condition, string what, int timeoutMs = 30000)
    {
        var watch = Stopwatch.StartNew();
        while (!condition())
        {
            if (watch.ElapsedMilliseconds > timeoutMs)
            {
                Assert.Fail($"Timeout after {timeoutMs} ms waiting for {what}");
            }

            PumpFormsFor(10);
        }
    }

    public static void PumpFormsFor(int milliseconds)
    {
        var watch = Stopwatch.StartNew();
        do
        {
            System.Windows.Forms.Application.DoEvents();
            Thread.Sleep(1);
        } while (watch.ElapsedMilliseconds < milliseconds);
    }

    /// <summary>Where tests save their screenshots: <c>ALPHATAB_TEST_OUT</c> or the results directory.</summary>
    public static string OutputDirectory(TestContext context)
    {
        var dir = System.Environment.GetEnvironmentVariable("ALPHATAB_TEST_OUT") ??
                  Path.Combine(context.TestRunResultsDirectory ?? Path.GetTempPath(), "screenshots");
        Directory.CreateDirectory(dir);
        return dir;
    }

    /// <summary>The number of threads of this process.</summary>
    public static int ThreadCount()
    {
        using var process = Process.GetCurrentProcess();
        return process.Threads.Count;
    }

    public static void ResetDpi()
    {
        Environment.HighDpiFactor = 1;
    }

    /// <summary>A left click at a screen position (physical pixels), as real input.</summary>
    public static void Click(int screenX, int screenY)
    {
        SetCursorPos(screenX, screenY);
        mouse_event(MouseEventLeftDown, 0, 0, 0, UIntPtr.Zero);
        mouse_event(MouseEventLeftUp, 0, 0, 0, UIntPtr.Zero);
    }

    private const uint MouseEventLeftDown = 0x0002;
    private const uint MouseEventLeftUp = 0x0004;

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetCursorPos(int x, int y);

    [DllImport("user32.dll")]
    private static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);
}

/// <summary>Reads the colors of a 32-bit BGRA pixel buffer.</summary>
internal sealed class Pixels
{
    private readonly byte[] _bgra;

    public Pixels(byte[] bgra, int width, int height)
    {
        _bgra = bgra;
        Width = width;
        Height = height;
    }

    public int Width { get; }
    public int Height { get; }

    public (byte R, byte G, byte B) At(int x, int y)
    {
        var i = (y * Width + x) * 4;
        return (_bgra[i + 2], _bgra[i + 1], _bgra[i]);
    }

    /// <summary>The number of pixels within the rectangle matching <paramref name="predicate"/>.</summary>
    public int Count(int left, int top, int width, int height, Func<(byte R, byte G, byte B), bool> predicate)
    {
        var count = 0;
        for (var y = System.Math.Max(0, top); y < System.Math.Min(Height, top + height); y++)
        {
            for (var x = System.Math.Max(0, left); x < System.Math.Min(Width, left + width); x++)
            {
                if (predicate(At(x, y)))
                {
                    count++;
                }
            }
        }

        return count;
    }

    /// <summary>A pixel tinted by the semi-transparent yellow bar cursor over a light background.</summary>
    public static bool IsBarCursorTint((byte R, byte G, byte B) c)
    {
        return c.R > 150 && c.G > 150 && c.B + 30 < c.R;
    }

    /// <summary>A pixel tinted by the semi-transparent blue selection over a light background.</summary>
    public static bool IsSelectionTint((byte R, byte G, byte B) c)
    {
        return c.B > 200 && c.B >= c.R + 10 && c.R > 150;
    }

    /// <summary>A pixel of the notation itself (dark).</summary>
    public static bool IsInk((byte R, byte G, byte B) c)
    {
        return c.R < 100 && c.G < 100 && c.B < 100;
    }
}
