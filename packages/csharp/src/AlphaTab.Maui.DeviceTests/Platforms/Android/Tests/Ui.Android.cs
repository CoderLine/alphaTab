using System.Threading.Tasks;
using AlphaTab.Maui.Platforms.Android;

namespace AlphaTab.Maui.DeviceTests;

internal static partial class Ui
{
    public static AlphaTabAndroidView PlatformView(AlphaTabView view)
    {
        return (AlphaTabAndroidView)view.Handler!.PlatformView!;
    }

    public static partial Task Idle()
    {
        return Task.Run(() => TestInstrumentation.Current.WaitForIdleSync());
    }

    /// <summary>Writes the line to logcat (tag ALPHATAB_TEST).</summary>
    public static partial void Report(string line)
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
}
