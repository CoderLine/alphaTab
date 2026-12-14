using System;
using System.Collections.Generic;
using System.Threading;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using TestClass = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethod = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;

namespace AlphaTab.Platform.CSharp;

[TestClass]
public class ManagedThreadWorkerTests
{
    [TestMethod]
    public void TerminateStopsTheWorkerThreadCleanly()
    {
        var unhandled = new List<object>();
        UnhandledExceptionEventHandler handler = (_, e) => unhandled.Add(e.ExceptionObject);
        AppDomain.CurrentDomain.UnhandledException += handler;
        try
        {
            var worker = new ManagedThreadAlphaTabRendererWorker(action => action());
            var ran = new ManualResetEventSlim();
            worker.PostToWorker(ran.Set);
            Assert.IsTrue(ran.Wait(5000));
            worker.Terminate();
            Assert.AreEqual(0, unhandled.Count);
        }
        finally
        {
            AppDomain.CurrentDomain.UnhandledException -= handler;
        }
    }
}
