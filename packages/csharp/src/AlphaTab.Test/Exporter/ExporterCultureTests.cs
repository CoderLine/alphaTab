using System.Globalization;
using System.Linq;
using AlphaTab.Importer;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using TestClass = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethod = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;

namespace AlphaTab.Exporter;

[TestClass]
public class ExporterCultureTests
{
    [TestMethod]
    public void FilesAreTheSameWithACommaAsDecimalSeparator()
    {
        var culture = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
            var expected = Export();

            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("de-DE");
            Assert.AreEqual("0,5", 0.5.ToString());
            CollectionAssert.AreEqual(expected, Export());
        }
        finally
        {
            CultureInfo.CurrentCulture = culture;
        }
    }

    private static byte[] Export()
    {
        // bend and whammy points, volume and balance and their positions, tempo and note playback have fractions
        var score = ScoreLoader.LoadAlphaTex(
            "\\tempo 92.5 . \\track \"A\" { volume 7.5 balance 3.5 } " +
            "3.3{be (0 0 10 1 60 3)}.4 {tu 3 volume 2.5} 3.3{nh}.4 {tu 3} 3.3.4 {tu 3 balance 1.5} " +
            "3.3.2 {tbe (0 0 20 -1 50 -3)}");
        return new Gp7Exporter().Export(score, null).ToArray<byte>();
    }
}
