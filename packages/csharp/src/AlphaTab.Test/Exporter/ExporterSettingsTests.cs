using AlphaTab.Importer;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using TestClass = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethod = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;

namespace AlphaTab.Exporter;

/// <summary>Exporter settings passed the way .NET code does it: as an instance with an object initializer.</summary>
[TestClass]
public class ExporterSettingsTests
{
    [TestMethod]
    public void AlphaTexExporterUsesTheGivenSettings()
    {
        var settings = new AlphaTexExporterSettings { Comments = true };
        var exporter = new AlphaTexExporter(settings);
        Assert.AreSame(settings, exporter.ExporterSettings);

        var score = ScoreLoader.LoadAlphaTex("\\title \"Test\" . C4.4 | D4.4");
        Assert.AreNotEqual(new AlphaTexExporter().ExportToString(score), exporter.ExportToString(score));
    }

    [TestMethod]
    public void Gp7ExporterUsesTheGivenSettings()
    {
        var settings = new Gp7ExporterSettings { ShowBackingTrackPanel = true };
        Assert.AreSame(settings, new Gp7Exporter(settings).ExporterSettings);
        Assert.IsFalse(new Gp7Exporter().ExporterSettings.ShowBackingTrackPanel);
    }
}
