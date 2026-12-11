using System;
using System.Threading.Tasks;
using AlphaTab.Platform.CSharp;
using Microsoft.Maui.Controls;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Maui.DeviceTests;

[TestClass]
public class LifecycleTests
{
    internal static int VisibleImages(AlphaTabApi api)
    {
        var count = 0;
        api.Surface.RenderSurface.ForEachVisibleImage((_, _) => count++);
        return count;
    }

    internal static async Task<NavigationPage> ShowNavigation()
    {
        return await Ui.Run(() =>
        {
            var navigation = new NavigationPage(new ContentPage { Title = "Start" });
            Ui.Window.Page = navigation;
            return navigation;
        });
    }

    internal static async Task PushAndPop(NavigationPage navigation, Func<AlphaTabView> createView,
        Func<AlphaTabApi> api)
    {
        await Microsoft.Maui.ApplicationModel.MainThread.InvokeOnMainThreadAsync(() =>
            navigation.PushAsync(new ContentPage { Content = createView() }));
        await Ui.WaitFor(api, () => VisibleImages(api()) > 0, "rendered partials");
        await Microsoft.Maui.ApplicationModel.MainThread.InvokeOnMainThreadAsync(() => navigation.PopAsync());
        await Ui.Idle();
    }

    [TestMethod]
    public async Task PoppingThePageDestroysTheOwnedEngine()
    {
        var navigation = await ShowNavigation();
        var settings = ControlDefaults.CreateSettings();
        settings.Player.PlayerMode = PlayerMode.Disabled;
        var view = new AlphaTabView { Settings = settings, Source = new AlphaTabSource.Tex(Ui.LongTex(16)) };
        AlphaTabApi? owned = null;
        await PushAndPop(navigation, () => view, () => owned ??= view.Api!);
        await Ui.Run(() =>
        {
            Assert.IsTrue(owned!.IsDestroyed);
            Assert.IsNull(view.Api);
        });
    }
}
