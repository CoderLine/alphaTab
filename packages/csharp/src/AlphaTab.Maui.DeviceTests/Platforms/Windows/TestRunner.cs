using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Maui.ApplicationModel;
using Microsoft.Maui.Controls;
using Microsoft.Testing.Platform.Builder;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Maui.DeviceTests;

/// <summary>
/// Runs the MSTest tests of this assembly in the app process when it is started with
/// <c>run-tests &lt;results directory&gt; [filter]</c>: the console output of the run
/// (<c>console.txt</c>), <c>report.txt</c> and <c>exitcode.txt</c> are written there, then the app quits.
/// WinUI needs an interactive session. Report extensions running out of process (TRX) do not work in an
/// app host, which starts no second test process.
/// </summary>
internal static class TestRunner
{
    private const int StdOutputHandle = -11;
    private const int StdErrorHandle = -12;

    [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetStdHandle(int stdHandle, IntPtr handle);

    public static string? ResultsDirectory { get; private set; }

    public static void StartIfRequested()
    {
        var args = System.Environment.GetCommandLineArgs();
        var index = Array.IndexOf(args, "run-tests");
        if (index < 0 || index + 1 >= args.Length)
        {
            return;
        }

        var results = Path.GetFullPath(args[index + 1]);
        Directory.CreateDirectory(results);
        ResultsDirectory = results;
        var filter = index + 2 < args.Length ? args[index + 2] : "TestCategory!=Measurement";
        Task.Run(async () =>
        {
            int exitCode;
            // the app has no console: the platform writes to the standard handles, so they point to a file
            await using var console = new FileStream(Path.Combine(results, "console.txt"), FileMode.Create,
                FileAccess.Write, FileShare.Read);
            SetStdHandle(StdOutputHandle, console.SafeFileHandle.DangerousGetHandle());
            SetStdHandle(StdErrorHandle, console.SafeFileHandle.DangerousGetHandle());
            try
            {
                var testArgs = new List<string>
                {
                    "--results-directory", results,
                    "--no-ansi", "--progress", "off", "--output", "detailed", "--filter", filter
                };
                var builder = await TestApplication.CreateBuilderAsync(testArgs.ToArray());
                builder.AddMSTest(() => new[] { typeof(TestRunner).Assembly });
                using var app = await builder.BuildAsync();
                exitCode = await app.RunAsync();
            }
            catch (Exception e)
            {
                await File.WriteAllTextAsync(Path.Combine(results, "crash.txt"), e.ToString());
                exitCode = -1;
            }

            await console.FlushAsync();
            await File.WriteAllTextAsync(Path.Combine(results, "exitcode.txt"), exitCode.ToString());
            MainThread.BeginInvokeOnMainThread(() => Application.Current!.Quit());
        });
    }
}
