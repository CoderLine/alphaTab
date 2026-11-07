namespace System.Runtime.Versioning;

/// <summary>
/// netstandard2.0 counterpart of the platform attribute built into .NET 5+, so the platform
/// compatibility analyzer sees the same annotations on both targets.
/// </summary>
[AttributeUsage(AttributeTargets.Assembly | AttributeTargets.Module | AttributeTargets.Class |
                AttributeTargets.Struct | AttributeTargets.Enum | AttributeTargets.Constructor |
                AttributeTargets.Method | AttributeTargets.Property | AttributeTargets.Field |
                AttributeTargets.Event | AttributeTargets.Interface,
    AllowMultiple = true, Inherited = false)]
internal sealed class SupportedOSPlatformAttribute : Attribute
{
    public SupportedOSPlatformAttribute(string platformName)
    {
        PlatformName = platformName;
    }

    public string PlatformName { get; }
}
