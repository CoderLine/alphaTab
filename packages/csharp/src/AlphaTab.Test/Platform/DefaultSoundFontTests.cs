using Microsoft.VisualStudio.TestTools.UnitTesting;
using TestClass = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethod = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;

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
