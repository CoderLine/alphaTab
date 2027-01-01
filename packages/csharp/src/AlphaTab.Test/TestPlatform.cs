using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.Collections;
using AlphaTab.Importer.AlphaTex;

namespace AlphaTab;

partial class TestPlatform
{
    private static readonly Lazy<string> PackageRoot = new(() =>
    {
        var folder = new DirectoryInfo(System.Environment.CurrentDirectory);
        while (!Path.Exists(Path.Combine(folder.FullName, ".git")))
        {
            folder = folder.Parent ?? throw new IOException(
                $"No repository above {System.Environment.CurrentDirectory}");
        }

        return Path.Combine(folder.FullName, "packages", "alphatab");
    });

    /// <summary>The full path of a file, given relative to the package <c>alphatab</c>.</summary>
    public static string FullPath(string path) => Path.Combine(PackageRoot.Value, path);

    public static Uint8Array LoadFileSync(string path) => new(File.ReadAllBytes(FullPath(path)));

    public static void SaveFile(string name, Uint8Array data)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(FullPath(name))!);
        File.WriteAllBytes(FullPath(name), ((IEnumerable<byte>)data).ToArray());
    }

    public static void DeleteFile(string name) => File.Delete(FullPath(name));

    public static IList<string> ListDirectory(string path) =>
        Directory.GetFiles(FullPath(path)).Select(f => Path.GetFileName(f)).ToList();

    public static Action Throttle(Action action, double delay)
    {
        CancellationTokenSource? last = null;
        return () =>
        {
            last?.Cancel();
            last = new CancellationTokenSource();
            Task.Delay((int)delay, last.Token)
                .ContinueWith(_ => action(), last.Token, TaskContinuationOptions.None, TaskScheduler.Default);
        };
    }

    public static bool IsInstance(object? value, object? type) => ((Type)type!).IsInstanceOfType(value);

    public static IEnumerable<object?>? ElementsOf(object? value) =>
        value is IEnumerable elements and not string ? elements.Cast<object?>() : null;

    public static IEnumerable<ArrayTuple<object?, object?>> EntriesOf(object? map) => ((IMap)map!).ObjectEntries();

    public static string GetConstructorName(object? value) => value!.GetType().Name;

    public static IList<T> EnumValues<T>(Type type) where T : struct, Enum => Enum.GetValues<T>();
}

partial class TestGlobals
{
    /// <summary>A lambda has no type of its own in C#.</summary>
    public static Expectation Expect(Action actual, string message = "") => new(actual, message, false);
}

partial class AlphaTexAstNodePlugin
{
    public bool Test(object? value) => value is AlphaTexAstNode;
}

partial class AlphaTexDiagnosticPlugin
{
    public bool Test(object? value) => value is AlphaTexDiagnostic;
}
