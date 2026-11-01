using System;
using System.IO;
using AlphaTab.Core.EcmaScript;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.AlphaSynth.TestHelpers;

/// <summary>
/// Platform half of the transpiled <c>TestData</c> fixture loader: paths are relative to the
/// <c>packages/alphasynth</c> directory, taken from <c>ALPHASYNTH_PACKAGE_ROOT</c> or found by
/// walking up from the working directory.
/// </summary>
internal partial class TestData
{
    private static readonly Lazy<string> PackageRoot = new(() =>
    {
        var fromEnv = System.Environment.GetEnvironmentVariable("ALPHASYNTH_PACKAGE_ROOT");
        if (!string.IsNullOrEmpty(fromEnv))
        {
            return fromEnv;
        }

        var dir = new DirectoryInfo(System.Environment.CurrentDirectory);
        while (dir != null)
        {
            var candidate = Path.Combine(dir.FullName, "packages", "alphasynth");
            if (Directory.Exists(Path.Combine(candidate, "test-data")))
            {
                return candidate;
            }

            dir = dir.Parent;
        }

        throw new IOException(
            $"packages/alphasynth not found above {System.Environment.CurrentDirectory}; set ALPHASYNTH_PACKAGE_ROOT");
    });

    public static Uint8Array LoadBytes(string path)
    {
        return new Uint8Array(File.ReadAllBytes(Path.Combine(PackageRoot.Value, path)));
    }

    public static void SkipIfMissing(string path)
    {
        if (!File.Exists(Path.Combine(PackageRoot.Value, path)))
        {
            Assert.Inconclusive(
                $"{path} is missing; provide it with `npm run test-data -w packages/alphasynth`");
        }
    }
}
