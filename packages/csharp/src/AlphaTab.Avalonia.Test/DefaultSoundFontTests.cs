using System.Text;
using AlphaTab.Platform.CSharp;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Avalonia.Test;

/// <summary>
/// The default SoundFont of a project that imports the build file of the AlphaTab.SoundFont package, as an
/// app referencing the package does.
/// </summary>
[TestClass]
public class DefaultSoundFontTests
{
    [TestMethod]
    public void TheEmbeddedDefaultSoundFontIsFound()
    {
        using var stream = DefaultSoundFont.Open();
        Assert.IsNotNull(stream);
        var header = new byte[12];
        Assert.AreEqual(12, stream.Read(header, 0, header.Length));
        Assert.AreEqual("RIFF", Encoding.ASCII.GetString(header, 0, 4));
        Assert.AreEqual("sfbk", Encoding.ASCII.GetString(header, 8, 4));
    }
}
