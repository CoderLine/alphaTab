using System;
using System.Threading.Tasks;
using AlphaTab.Maui.Platforms.Android;
using AlphaTab.Platform.CSharp;
using Microsoft.Maui.Controls;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using Debug = Android.OS.Debug;

namespace AlphaTab.Maui.DeviceTests;

[TestClass]
public class LifecycleTests
{
    public TestContext TestContext { get; set; } = null!;

    private static int VisibleImages(AlphaTabApi api)
    {
        var count = 0;
        api.Surface.RenderSurface.ForEachVisibleImage((_, _) => count++);
        return count;
    }

    private static (long Native, long Java, long Managed) Memory()
    {
        for (var i = 0; i < 3; i++)
        {
            GC.Collect();
            GC.WaitForPendingFinalizers();
            Java.Lang.Runtime.GetRuntime()!.Gc();
        }

        var runtime = Java.Lang.Runtime.GetRuntime()!;
        return (Debug.NativeHeapAllocatedSize, runtime.TotalMemory() - runtime.FreeMemory(), GC.GetTotalMemory(true));
    }

    private static async Task<NavigationPage> ShowNavigation()
    {
        return await Ui.Run(() =>
        {
            var navigation = new NavigationPage(new ContentPage { Title = "Start" });
            Ui.Window.Page = navigation;
            return navigation;
        });
    }

    private static async Task PushAndPop(NavigationPage navigation, Func<AlphaTabView> createView,
        Func<AlphaTabApi> api)
    {
        await Microsoft.Maui.ApplicationModel.MainThread.InvokeOnMainThreadAsync(() =>
            navigation.PushAsync(new ContentPage { Content = createView() }));
        await Ui.WaitFor(api, () => VisibleImages(api()) > 0, "rendered partials");
        await Microsoft.Maui.ApplicationModel.MainThread.InvokeOnMainThreadAsync(() => navigation.PopAsync());
        TestInstrumentation.Current.WaitForIdleSync();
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

    [TestMethod]
    public async Task InjectedEngineSurvivesPagesWithoutLeakingBitmaps()
    {
        var navigation = await ShowNavigation();
        var api = await Ui.Run(() =>
        {
            var settings = ControlDefaults.CreateSettings();
            settings.Player.PlayerMode = PlayerMode.Disabled;
            return new AlphaTabApi(settings);
        });
        var source = new AlphaTabSource.Tex(Ui.LongTex(64));
        try
        {
            var loads = 0;
            await Ui.Run(() => api.ScoreLoaded.On(_ => loads++));
            await PushAndPop(navigation, () => new AlphaTabView { Api = api, Source = source }, () => api);
            var before = await Ui.Run(Memory);
            for (var i = 0; i < 10; i++)
            {
                await PushAndPop(navigation, () => new AlphaTabView { Api = api, Source = source }, () => api);
            }

            var after = await Ui.Run(Memory);
            await Ui.Run(() =>
            {
                Assert.IsFalse(api.IsDestroyed);
                Assert.IsFalse(api.Surface.IsAttached);
                Assert.AreEqual(0, VisibleImages(api));
                Assert.AreEqual(0, ((AndroidBitmapAdapter)api.Facade.Images).PooledCount);
                Assert.AreEqual(1, loads, "the engine keeps its score across the pages");
            });
            Ui.Report(
                $"memory before/after 10 push/pop cycles: native {before.Native / 1024} / {after.Native / 1024} KiB, " +
                $"java {before.Java / 1024} / {after.Java / 1024} KiB, managed {before.Managed / 1024} / {after.Managed / 1024} KiB");
            Assert.IsTrue(after.Native - before.Native < 8 * 1024 * 1024,
                $"native heap grew by {(after.Native - before.Native) / 1024} KiB");
        }
        finally
        {
            await Ui.Run(api.Destroy);
        }
    }
}
