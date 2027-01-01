namespace AlphaTab.AlphaSynth.TestHelpers;

internal partial class TestData
{
    public static Uint8Array LoadBytes(string path) => TestPlatform.LoadFileSync($"../alphasynth/{path}");
}
