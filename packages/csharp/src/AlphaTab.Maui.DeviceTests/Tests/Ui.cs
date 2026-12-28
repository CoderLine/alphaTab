using System;
using System.Threading.Tasks;
using Microsoft.Maui.ApplicationModel;
using Microsoft.Maui.Controls;

namespace AlphaTab.Maui.DeviceTests;

/// <summary>Runs test steps on the UI thread and waits for model changes.</summary>
internal static partial class Ui
{
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(30);

    public static Task Run(Action action) => MainThread.InvokeOnMainThreadAsync(action);

    public static Task<T> Run<T>(Func<T> func) => MainThread.InvokeOnMainThreadAsync(func);

    public static Window Window => Application.Current!.Windows[0];

    /// <summary>
    /// Shows <paramref name="view"/> as the only content of the window; completes once the view has its
    /// handler (and so its engine).
    /// </summary>
    public static async Task Show(View view)
    {
        var connected = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        await Run(() =>
        {
            view.HandlerChanged += (_, _) =>
            {
                if (view.Handler != null)
                {
                    connected.TrySetResult();
                }
            };
            Window.Page = new ContentPage { Content = view };
            if (view.Handler != null)
            {
                connected.TrySetResult();
            }
        });
        await connected.Task.WaitAsync(Timeout);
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
            var offContent = a.Surface.RenderSurface.AddChangeListener((_, _) => Check());
            var offCursors = a.Surface.Cursors.AddChangeListener(_ => Check());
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

    /// <summary>Completes once the UI thread processed the input and layout queued so far.</summary>
    public static partial Task Idle();

    /// <summary>Writes a result line that is reported also for passing tests.</summary>
    public static partial void Report(string line);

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
