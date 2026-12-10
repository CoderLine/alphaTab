using System;
using System.Threading.Tasks;
using AlphaTab.Platform.CSharp;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Maui.DeviceTests;

[TestClass]
public class LoadTests
{
    private static async Task<Model.Score> LoadInView(AlphaTabSource source)
    {
        var settings = ControlDefaults.CreateSettings();
        settings.Player.PlayerMode = PlayerMode.Disabled;
        var view = new AlphaTabView { Settings = settings, Source = source };
        await Ui.Show(view);
        var api = await Ui.Run(() => view.Api!);
        await Ui.WaitFor(() => api, () => api.Score != null, "the score");
        return await Ui.Run(() => api.Score!);
    }

    [TestMethod]
    public async Task LoadsAContentUri()
    {
        var score = await LoadInView(new AlphaTabSource.Uri(new Uri(ScoreProvider.CanonUri)));
        Assert.IsTrue(score.Tracks.Count > 1);
    }

    [TestMethod]
    public async Task LoadsAnAppPackageFile()
    {
        var score = await LoadInView(new AlphaTabSource.Asset("canon.gp5"));
        Assert.IsTrue(score.Tracks.Count > 1);
    }

    [TestMethod]
    public async Task LoadsARelativeUriAsAppPackageFile()
    {
        var source = (AlphaTabSource)new AlphaTabSourceConverter().ConvertFrom("canon.gp5")!;
        var score = await LoadInView(source);
        Assert.IsTrue(score.Tracks.Count > 1);
    }
}
