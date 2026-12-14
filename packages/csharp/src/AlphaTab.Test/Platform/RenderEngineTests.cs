using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Platform;

[Microsoft.VisualStudio.TestTools.UnitTesting.TestClass]
public class RenderEngineTests
{
    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void GdiIsRegisteredOnlyOnWindows()
    {
        Assert.AreEqual(System.OperatingSystem.IsWindows(), Environment.RenderEngines.Has("gdi"));
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void GdiFallsBackToDefaultWhereUnsupported()
    {
        if (System.OperatingSystem.IsWindows())
        {
            Assert.AreNotSame(Environment.RenderEngines.Get("default"), Environment.GetRenderEngineFactory("gdi"));
        }
        else
        {
            Assert.AreSame(Environment.RenderEngines.Get("default"), Environment.GetRenderEngineFactory("gdi"));
        }
    }
}
