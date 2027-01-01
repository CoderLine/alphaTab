using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Platform.CSharp;

/// <summary>The default SoundFont of an app that does not embed the resource of the AlphaTab.SoundFont package.</summary>
[TestClass]
public class DefaultSoundFontTests
{
    [TestMethod]
    public void WithoutTheEmbeddedResourceThereIsNoDefaultSoundFont()
    {
        Assert.IsNull(DefaultSoundFont.Open());
    }
}
