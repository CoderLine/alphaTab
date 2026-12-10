using System;
using System.Threading.Tasks;
using AlphaTab.Maui.Platforms.Android;
using Microsoft.Maui.ApplicationModel;
using Microsoft.Maui.Controls;

namespace AlphaTab.Maui.DeviceTests;

/// <summary>Runs test steps on the UI thread and waits for model changes.</summary>
internal static class Ui
{
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(30);

    public static Task Run(Action action) => MainThread.InvokeOnMainThreadAsync(action);

    public static Task<T> Run<T>(Func<T> func) => MainThread.InvokeOnMainThreadAsync(func);

    public static Window Window => Application.Current!.Windows[0];

    /// <summary>Shows <paramref name="view"/> as the only content of the window.</summary>
    public static Task Show(View view)
    {
        return Run(() => Window.Page = new ContentPage { Content = view });
    }

    public static AlphaTabAndroidView PlatformView(AlphaTabView view)
    {
        return (AlphaTabAndroidView)view.Handler!.PlatformView!;
    }

    /// <summary>
    /// Completes once <paramref name="condition"/> holds, checked on the UI thread now and whenever the
    /// models of the surface of <paramref name="api"/> or its player state change.
    /// </summary>
    public static async Task WaitFor(Func<AlphaTabApi> api, Func<bool> condition, string what,
        Func<string>? describe = null)
    {
        var done = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Action? unsubscribe = null;
        await Run(() =>
        {
            void Check()
            {
                if (condition())
                {
                    done.TrySetResult();
                }
            }

            var a = api();
            var offContent = a.Surface.RenderSurface.AddChangeListener(Check);
            var offCursors = a.Surface.Cursors.AddChangeListener(Check);
            var offState = a.PlayerStateChanged.On(_ => Check());
            var offPosition = a.PlayerPositionChanged.On(_ => Check());
            var offScore = a.ScoreLoaded.On(_ => Check());
            var offReady = a.PlayerReady.On(Check);
            var offMidi = a.MidiLoaded.On(_ => Check());
            var offSoundFont = a.SoundFontLoaded.On(Check);
            var offError = a.Error.On(e => done.TrySetException(e));
            unsubscribe = () =>
            {
                offContent();
                offCursors();
                offState();
                offPosition();
                offScore();
                offReady();
                offMidi();
                offSoundFont();
                offError();
            };
            Check();
        });
        try
        {
            await done.Task.WaitAsync(Timeout);
        }
        catch (TimeoutException)
        {
            var state = describe == null ? "" : ": " + await Run(describe);
            throw new TimeoutException($"Timed out waiting for {what}{state}");
        }
        finally
        {
            await Run(() => unsubscribe?.Invoke());
        }
    }

    /// <summary>Writes a result line to logcat (tag ALPHATAB_TEST), also for passing tests.</summary>
    public static void Report(string line)
    {
        global::Android.Util.Log.Info("ALPHATAB_TEST", line);
    }

    /// <summary>
    /// Saves a screenshot as <c>&lt;name&gt;.png</c> in the app's external files directory
    /// (<c>/sdcard/Android/data/net.alphatab.maui.devicetests/files</c>), which adb can read.
    /// </summary>
    public static void Screenshot(string name)
    {
        var instrumentation = TestInstrumentation.Current;
        instrumentation.WaitForIdleSync();
        using var bitmap = instrumentation.UiAutomation?.TakeScreenshot();
        if (bitmap == null)
        {
            return;
        }

        var directory = instrumentation.TargetContext!.GetExternalFilesDir(null)!.AbsolutePath;
        using var file = System.IO.File.Create(System.IO.Path.Combine(directory, name + ".png"));
        bitmap.Compress(global::Android.Graphics.Bitmap.CompressFormat.Png!, 100, file);
    }

    /// <summary>A score of <paramref name="bars"/> bars, long enough to scroll.</summary>
    public static string LongTex(int bars)
    {
        var sb = new System.Text.StringBuilder("\\title \"Long\" .");
        for (var i = 0; i < bars; i++)
        {
            sb.Append(" 3.3 5.3 7.3 8.3 |");
        }

        return sb.ToString().TrimEnd('|');
    }
}
