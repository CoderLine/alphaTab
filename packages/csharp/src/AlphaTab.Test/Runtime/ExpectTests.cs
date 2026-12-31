using System;
using System.Collections.Generic;
using AlphaTab.Test;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using TestClass = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethod = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;

namespace AlphaTab.Runtime;

/// <summary>The assertions of the generated tests reject the same values as vitest.</summary>
[TestClass]
public class ExpectTests
{
    private static void Fails(Action assertion)
    {
        Assert.ThrowsExactly<AssertFailedException>(assertion);
    }

    [TestMethod]
    public void ComparisonsNeedANumber()
    {
        Fails(() => TestGlobals.Expect(double.NaN).ToBeLessThan(1));
        Fails(() => TestGlobals.Expect(double.NaN).ToBeLessThanOrEqual(1));
        Fails(() => TestGlobals.Expect(double.NaN).ToBeGreaterThan(1));
        Fails(() => TestGlobals.Expect((double?)null).ToBeLessThan(1));
        Fails(() => TestGlobals.Expect((double?)null).ToBeGreaterThan(1));
        Fails(() => TestGlobals.Expect((double?)null).Not().ToBeGreaterThan(1));
        TestGlobals.Expect(double.NaN).Not().ToBeLessThan(1);
        TestGlobals.Expect(1).ToBeLessThanOrEqual(1);
    }

    [TestMethod]
    public void TruthFollowsJavaScript()
    {
        foreach (var value in new object?[] { null, false, "", 0, 0.0, double.NaN })
        {
            Fails(() => TestGlobals.Expect(value).ToBeTruthy());
            Fails(() => TestGlobals.Expect(value).Not().ToBeFalsy());
            TestGlobals.Expect(value).ToBeFalsy();
            TestGlobals.Expect(value).Not().ToBeTruthy();
        }

        foreach (var value in new object[] { true, "a", 1, -0.5, new List<double>() })
        {
            Fails(() => TestGlobals.Expect(value).ToBeFalsy());
            Fails(() => TestGlobals.Expect(value).Not().ToBeTruthy());
            TestGlobals.Expect(value).ToBeTruthy();
            TestGlobals.Expect(value).Not().ToBeFalsy();
        }
    }

    [TestMethod]
    public void EqualityComparesContentAndTheSignOfZero()
    {
        Fails(() => TestGlobals.Expect(new List<double> { 1 }).Not().ToEqual(new List<double> { 1 }));
        TestGlobals.Expect(new List<double> { 1 }).Not().ToEqual(new List<double> { 2 });
        Fails(() => TestGlobals.Expect(-0.0).ToBe(0));
        Fails(() => TestGlobals.Expect(-0.0).ToEqual(0));
        TestGlobals.Expect(double.NaN).ToBe(double.NaN);
    }
}
