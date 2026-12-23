using System.Linq;
using System.Threading.Tasks;
using AlphaTab.Exporter;
using AlphaTab.Importer;
using AlphaTab.Model;
using AlphaTab.Rendering;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Runtime;

/// <summary>
/// Several threads load, copy, export and render scores of their own at the same time.
/// </summary>
[Microsoft.VisualStudio.TestTools.UnitTesting.TestClass]
public class ParallelScoresTests
{
    private const int ScoreCount = 64;

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void ParallelRoundTripsKeepTheirContent()
    {
        var expected = Enumerable.Range(0, ScoreCount).Select(RoundTrip).ToArray();
        var actual = new string[ScoreCount];

        Parallel.For(0, ScoreCount, new ParallelOptions { MaxDegreeOfParallelism = 8 },
            i => actual[i] = RoundTrip(i));

        CollectionAssert.AreEqual(expected, actual);
        Assert.AreEqual(ScoreCount, expected.Distinct().Count());
    }

    private static string RoundTrip(int index)
    {
        var settings = new Settings();
        settings.Core.Engine = "svg";
        var score = ScoreLoader.LoadAlphaTex(CreateAlphaTex(index), settings);

        var copy = JsonConverter.JsObjectToScore(JsonConverter.ScoreToJsObject(score), settings);
        var exported = ScoreLoader.LoadScoreFromBytes(new Gp7Exporter().Export(copy, settings), settings);
        Render(exported, settings);

        return new AlphaTexExporter().ExportToString(exported, settings);
    }

    private static void Render(Score score, Settings settings)
    {
        System.Exception? error = null;
        var renderer = new ScoreRenderer(settings) { Width = 800 };
        renderer.Error.On(e => error = e);
        renderer.RenderScore(score, new AlphaTab.Collections.List<double> { 0 });
        renderer.Destroy();
        if (error != null)
        {
            throw new System.AggregateException(error);
        }
    }

    private static string CreateAlphaTex(int index)
    {
        var bars = Enumerable.Range(0, 12).Select(bar =>
        {
            var fret = (index + bar) % 12;
            return $"{fret}.3{{slur s{bar}}} {fret + 2}.3 {fret + 5}.3{{slur s{bar}}} {fret}.4{{h}} {fret + 1}.4 -.4 r.8 r.8";
        });
        return $"\\title \"{index}\" . :8 " + string.Join(" | ", bars);
    }
}
