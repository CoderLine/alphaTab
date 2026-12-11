using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using Android.App;
using Android.Content;
using Android.OS;
using Android.Runtime;
using Microsoft.Testing.Platform.Builder;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Maui.DeviceTests;

/// <summary>
/// Starts the app and runs the MSTest tests of this assembly in its process. The instrumentation
/// argument <c>filter</c> (<c>-e filter "Name~Render"</c>) selects tests by the MSTest filter syntax;
/// without one, all tests except the measurements run. The test output goes to logcat (tag DOTNET);
/// the result bundle holds the exit code of the run.
/// </summary>
[Instrumentation(Name = "net.alphatab.maui.devicetests.TestInstrumentation")]
public sealed class TestInstrumentation : Instrumentation
{
    private Bundle? _arguments;

    public TestInstrumentation(IntPtr handle, JniHandleOwnership ownership) : base(handle, ownership)
    {
    }

    /// <summary>The running instrumentation, for tests injecting input.</summary>
    public static TestInstrumentation Current { get; private set; } = null!;

    /// <summary>The arguments of the instrumentation (<c>am instrument -e name value</c>).</summary>
    public Bundle? Arguments => _arguments;

    /// <summary>The activity started for the run.</summary>
    public Activity MainActivity { get; private set; } = null!;

    public override void OnCreate(Bundle? arguments)
    {
        base.OnCreate(arguments);
        _arguments = arguments;
        Start();
    }

    public override void OnStart()
    {
        base.OnStart();
        Current = this;
        var intent = new Intent(TargetContext!, typeof(MainActivity));
        intent.AddFlags(ActivityFlags.NewTask);
        MainActivity = StartActivitySync(intent)!;
        WaitForIdleSync();

        var results = Path.Combine(TargetContext!.FilesDir!.AbsolutePath, "TestResults");
        var args = new List<string>
        {
            "--results-directory", results, "--no-ansi", "--progress", "off", "--output", "detailed"
        };
        var filter = _arguments?.GetString("filter");
        args.Add("--filter");
        args.Add(string.IsNullOrEmpty(filter) ? "TestCategory!=Measurement" : filter);

        var output = new StringWriter();
        var console = Console.Out;
        Console.SetOut(output);
        int exitCode;
        try
        {
            exitCode = Task.Run(() => Run(args.ToArray())).GetAwaiter().GetResult();
        }
        catch (Exception e)
        {
            output.WriteLine(e.ToString());
            exitCode = -1;
        }
        finally
        {
            Console.SetOut(console);
        }

        var bundle = new Bundle();
        bundle.PutString(InstrumentationReportKeyStreamresult, output + $"\nexit code: {exitCode}\n");
        bundle.PutInt("exitCode", exitCode);
        Finish(exitCode == 0 ? Result.Ok : Result.Canceled, bundle);
    }

    private static async Task<int> Run(string[] args)
    {
        var builder = await TestApplication.CreateBuilderAsync(args);
        builder.AddMSTest(() => new[] { typeof(TestInstrumentation).Assembly });
        using var app = await builder.BuildAsync();
        return await app.RunAsync();
    }

    private const string InstrumentationReportKeyStreamresult = "stream";
}
