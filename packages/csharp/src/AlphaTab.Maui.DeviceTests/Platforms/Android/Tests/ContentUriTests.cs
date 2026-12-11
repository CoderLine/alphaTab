using System;
using System.Threading.Tasks;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Maui.DeviceTests;

[TestClass]
public class ContentUriTests
{
    [TestMethod]
    public async Task LoadsAContentUri()
    {
        var score = await LoadTests.LoadInView(new AlphaTabSource.Uri(new Uri(ScoreProvider.CanonUri)));
        Assert.IsTrue(score.Tracks.Count > 1);
    }
}
