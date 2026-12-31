using System.Globalization;
using System.IO;
using AlphaTab.Exporter;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using TestClass = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethod = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;

namespace AlphaTab.Importer;

[TestClass]
public class ImporterCultureTests
{
    [TestMethod]
    [DataRow("capella/twinkle-mozart.capx")]
    [DataRow("guitarpro3/dead.gp3")]
    [DataRow("guitarpro4/dead.gp4")]
    [DataRow("guitarpro5/canon.gp5")]
    [DataRow("guitarpro6/dead.gpx")]
    [DataRow("guitarpro7/lyrics-template.gp")]
    [DataRow("guitarpro8/directions.gp")]
    [DataRow("musicxml3/chord-diagram.musicxml")]
    public void FilesLoadTheSameWithAThaiCulture(string file)
    {
        var culture = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
            var expected = Load(file);

            // punctuation has no weight in this culture: every text contains "/"
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("th-TH");
            Assert.AreEqual(0, "text".IndexOf("/"));
            Assert.AreEqual(expected, Load(file));
        }
        finally
        {
            CultureInfo.CurrentCulture = culture;
        }
    }

    private static string Load(string file)
    {
        var data = File.ReadAllBytes(Path.Combine(TestPlatform.AlphaTabProjectRoot.Value, "test-data", file));
        var score = ScoreLoader.LoadScoreFromBytes(new Uint8Array(data));
        return new AlphaTexExporter().ExportToString(score);
    }
}
