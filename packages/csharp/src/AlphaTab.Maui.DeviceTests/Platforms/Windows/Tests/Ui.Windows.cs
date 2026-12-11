using System.IO;
using System.Threading.Tasks;
using AlphaTab.Maui.Platforms.Windows;

namespace AlphaTab.Maui.DeviceTests;

internal static partial class Ui
{
    private static readonly object ReportLock = new();

    public static AlphaTabWinUIView PlatformView(AlphaTabView view)
    {
        return (AlphaTabWinUIView)view.Handler!.PlatformView!;
    }

    public static partial async Task Idle()
    {
        // two round trips: the first lets queued layout run, the second waits for what it queued
        await Run(() => { });
        await Task.Delay(100);
        await Run(() => { });
    }

    /// <summary>Appends the line to <c>report.txt</c> in the results directory.</summary>
    public static partial void Report(string line)
    {
        lock (ReportLock)
        {
            File.AppendAllText(Path.Combine(TestRunner.ResultsDirectory ?? ".", "report.txt"), line + "\n");
        }
    }
}
