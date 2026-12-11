using System.Threading;
using Android.OS;
using Android.Views;

namespace AlphaTab.Maui.DeviceTests;

/// <summary>Touch input injected through the instrumentation, as the system dispatches it.</summary>
internal static class Input
{
    private static void Send(long downTime, MotionEventActions action, float x, float y)
    {
        using var e = MotionEvent.Obtain(downTime, SystemClock.UptimeMillis(), action, x, y, 0)!;
        e.SetSource(InputSourceType.Touchscreen);
        TestInstrumentation.Current.SendPointerSync(e);
    }

    /// <summary>Drags from one screen position to another in <paramref name="durationMs"/>.</summary>
    public static void Swipe(float fromX, float fromY, float toX, float toY, int durationMs)
    {
        const int steps = 10;
        var down = SystemClock.UptimeMillis();
        Send(down, MotionEventActions.Down, fromX, fromY);
        for (var i = 1; i <= steps; i++)
        {
            Thread.Sleep(durationMs / steps);
            Send(down, MotionEventActions.Move, fromX + (toX - fromX) * i / steps, fromY + (toY - fromY) * i / steps);
        }

        Send(down, MotionEventActions.Up, toX, toY);
    }

    public static void Tap(float x, float y)
    {
        var down = SystemClock.UptimeMillis();
        Send(down, MotionEventActions.Down, x, y);
        Send(down, MotionEventActions.Up, x, y);
    }

    /// <summary>Holds a finger for <paramref name="holdMs"/>, drags it to the second position and lifts it.</summary>
    public static void LongPressDrag(float x, float y, float toX, float toY, int holdMs)
    {
        var down = SystemClock.UptimeMillis();
        Send(down, MotionEventActions.Down, x, y);
        Thread.Sleep(holdMs);
        const int steps = 5;
        for (var i = 1; i <= steps; i++)
        {
            Thread.Sleep(20);
            Send(down, MotionEventActions.Move, x + (toX - x) * i / steps, y + (toY - y) * i / steps);
        }

        Send(down, MotionEventActions.Up, toX, toY);
    }
}
