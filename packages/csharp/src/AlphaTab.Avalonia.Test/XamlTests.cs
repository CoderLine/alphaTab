using System.Linq;
using AlphaTab.Platform.CSharp;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using static AlphaTab.Avalonia.Test.TestHelpers;

namespace AlphaTab.Avalonia.Test;

/// <summary>The properties of the control set from compiled XAML: type converters and bindings.</summary>
[TestClass]
public class XamlTests
{
    [TestMethod]
    public void XamlSetsSourceTracksAndBindsTheEngine()
    {
        HeadlessSession.Run(() =>
        {
            var engine = new AlphaTabApi(SilentSettings());
            var window = new XamlWindow { DataContext = new XamlViewModel(engine) };
            var view = window.AlphaTab;

            Assert.AreEqual(new AlphaTabSource.Uri(new System.Uri("avares://AlphaTab.Avalonia.Test/Assets/canon.gp5")),
                view.Source);
            Assert.AreEqual(TrackSelection.Indexes(0, 2), view.TrackSelection);
            Assert.AreSame(engine, view.Api, "the engine is bound from the view model");
            Assert.AreSame(engine.State, view.State);

            window.Show();
            HeadlessSession.PumpUntil(() => engine.Score != null, "the avares: source");
            WaitForPartials(engine);
            var rendered = engine.Tracks.Select(t => t.Index).ToArray();
            CollectionAssert.AreEqual(new[] { 0.0, 2.0 }, rendered,
                $"the track selection is rendered (got {string.Join(",", rendered)} of {engine.Score!.Tracks.Count})");
            Assert.IsNull(engine.State.Error);
            window.Close();
            engine.Destroy();
        });
    }
}
