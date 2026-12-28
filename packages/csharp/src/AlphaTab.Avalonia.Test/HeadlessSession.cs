using System;
using System.Diagnostics;
using System.Threading;
using Avalonia;
using Avalonia.Headless;
using Avalonia.Styling;
using Avalonia.Themes.Fluent;
using Avalonia.Threading;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Avalonia.Test;

/// <summary>The application of the tests: the Fluent theme, without the alphaTab theme.</summary>
public sealed class TestApp : Application
{
    public override void Initialize()
    {
        RequestedThemeVariant = ThemeVariant.Light;
        Styles.Add(new FluentTheme());
    }

    /// <summary>Headless with real Skia drawing and text shaping.</summary>
    public static AppBuilder BuildAvaloniaApp()
    {
        return AppBuilder.Configure<TestApp>()
            .UseSkia()
            .UseHarfBuzz()
            .UseHeadless(new AvaloniaHeadlessPlatformOptions { UseHeadlessDrawing = false });
    }
}

/// <summary>
/// Runs the tests on the UI thread of one headless Avalonia session; Avalonia.Headless has no MSTest
/// adapter.
/// </summary>
[TestClass]
public static class HeadlessSession
{
    private static HeadlessUnitTestSession? _session;

    [AssemblyInitialize]
    public static void Start(TestContext context)
    {
        _session = HeadlessUnitTestSession.StartNew(typeof(TestApp));
    }

    [AssemblyCleanup]
    public static void Stop()
    {
        _session?.Dispose();
        _session = null;
    }

    /// <summary>Runs <paramref name="test"/> on the UI thread and waits for it.</summary>
    public static void Run(Action test)
    {
        _session!.Dispatch(test, CancellationToken.None).GetAwaiter().GetResult();
    }

    /// <summary>
    /// Processes dispatcher jobs and render ticks on the UI thread until <paramref name="condition"/>
    /// holds, failing after <paramref name="timeoutMs"/>.
    /// </summary>
    public static void PumpUntil(Func<bool> condition, string what, int timeoutMs = 20000)
    {
        var watch = Stopwatch.StartNew();
        while (!condition())
        {
            if (watch.ElapsedMilliseconds > timeoutMs)
            {
                Assert.Fail($"Timed out after {timeoutMs} ms waiting for {what}.");
            }

            Pump();
            Thread.Sleep(5);
        }
    }

    /// <summary>Processes the pending dispatcher jobs and one render tick.</summary>
    public static void Pump()
    {
        Dispatcher.UIThread.RunJobs();
        AvaloniaHeadlessPlatform.ForceRenderTimerTick();
        Dispatcher.UIThread.RunJobs();
    }

    /// <summary>Runs the dispatcher with its timers for <paramref name="milliseconds"/>.</summary>
    public static void RunFor(int milliseconds)
    {
        var frame = new DispatcherFrame();
        DispatcherTimer.RunOnce(() => frame.Continue = false, TimeSpan.FromMilliseconds(milliseconds));
        Dispatcher.UIThread.PushFrame(frame);
    }

    /// <summary>Pumps for <paramref name="milliseconds"/>.</summary>
    public static void PumpFor(int milliseconds)
    {
        var watch = Stopwatch.StartNew();
        while (watch.ElapsedMilliseconds < milliseconds)
        {
            Pump();
            Thread.Sleep(5);
        }
    }
}
