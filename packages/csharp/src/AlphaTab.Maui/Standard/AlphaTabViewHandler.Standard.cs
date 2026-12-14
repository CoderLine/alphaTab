namespace AlphaTab.Maui;

public partial class AlphaTabViewHandler
{
    /// <summary>The platform-neutral build has no input: every engine mouse-down counts as a click.</summary>
    private bool IsClickGesture => true;

    /// <inheritdoc />
    protected override object CreatePlatformView()
    {
        return new object();
    }
}
