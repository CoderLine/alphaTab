using System;
using System.Threading.Tasks;
using AlphaTab.Maui.Platforms.Android;
using AlphaTab.Platform.CSharp;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using Debug = Android.OS.Debug;

namespace AlphaTab.Maui.DeviceTests;

[TestClass]
public class MemoryTests
{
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

    [TestMethod]
    public async Task InjectedEngineSurvivesPagesWithoutLeakingBitmaps()
    {
        var navigation = await LifecycleTests.ShowNavigation();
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
            await LifecycleTests.PushAndPop(navigation, () => new AlphaTabView { Api = api, Source = source }, () => api);
            var before = await Ui.Run(Memory);
            for (var i = 0; i < 10; i++)
            {
                await LifecycleTests.PushAndPop(navigation, () => new AlphaTabView { Api = api, Source = source }, () => api);
            }

            var after = await Ui.Run(Memory);
            await Ui.Run(() =>
            {
                Assert.IsFalse(api.IsDestroyed);
                Assert.IsFalse(api.Surface.IsAttached);
                Assert.AreEqual(0, LifecycleTests.VisibleImages(api));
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
