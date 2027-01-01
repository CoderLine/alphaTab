using System.Diagnostics;

namespace AlphaTab.Core;

internal partial class Console
{
    private static void _write(string level, string text)
    {
        Trace.WriteLine(text, $"AlphaTab {level}");
    }
}
