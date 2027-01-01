using System.Globalization;
using System.IO;
using AlphaTab.Exporter;
using Microsoft.VisualStudio.TestTools.UnitTesting;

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

    [TestMethod]
    public void NamesAreReadTheSameWithATurkishCulture()
    {
        var culture = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("tr-TR");
            Assert.AreEqual("\u0131", "I".ToLower());
            var settings = AlphaTab.Model.JsonConverter.JsObjectToSettings(new System.Collections.Generic.Dictionary<string, object?>
            {
                ["core"] = new System.Collections.Generic.Dictionary<string, object?> { ["logLevel"] = "INFO" },
                ["importer"] = new System.Collections.Generic.Dictionary<string, object?> { ["encoding"] = "WINDOWS-1251" }
            });
            Assert.AreEqual(LogLevel.Info, settings.Core.LogLevel);
            var data = System.Text.Encoding.ASCII.GetBytes("\\title \"?\" . 3.3.4 3.3.4 3.3.4 3.3.4");
            data[8] = 0xCF;
            Assert.AreEqual("\u041F", ScoreLoader.LoadScoreFromBytes(new Uint8Array(data), settings).Title);
        }
        finally
        {
            CultureInfo.CurrentCulture = culture;
        }
    }

    private static string Load(string file)
    {
        var score = ScoreLoader.LoadScoreFromBytes(TestPlatform.LoadFileSync($"test-data/{file}"));
        return new AlphaTexExporter().ExportToString(score);
    }
}
