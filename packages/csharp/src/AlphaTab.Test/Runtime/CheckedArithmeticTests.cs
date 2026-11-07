using System;
using AlphaTab.AlphaSynth.Core;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Runtime;

/// <summary>
/// The test run compiles with <c>CheckForOverflowUnderflow</c> (Q6): an explicit narrowing cast
/// whose value does not fit, and <c>uint32</c> arithmetic that wraps, throw there instead of
/// silently diverging from JavaScript. The functions under test are transpiled
/// (<c>packages/alphasynth/test/core/numeric-family.test.ts</c>). Without overflow checking (a
/// plain <c>dotnet test</c>) the same calls keep the low bits.
/// </summary>
[Microsoft.VisualStudio.TestTools.UnitTesting.TestClass]
public class CheckedArithmeticTests
{
    private static bool IsArithmeticChecked()
    {
        var max = int.MaxValue;
        try
        {
            max++;
            return false;
        }
        catch (OverflowException)
        {
            return true;
        }
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void UnmaskedNarrowingCastThrowsWhenChecked()
    {
        Assert.AreEqual((short)32767, NumericFamilyFunctions.NarrowUnmasked(32767));
        Assert.AreEqual((short)-32768, NumericFamilyFunctions.NarrowUnmasked(-32768));
        if (IsArithmeticChecked())
        {
            Assert.ThrowsExactly<OverflowException>(() => NumericFamilyFunctions.NarrowUnmasked(40000));
        }
        else
        {
            Assert.AreEqual((short)-25536, NumericFamilyFunctions.NarrowUnmasked(40000));
        }
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void WrappingUint32AdditionThrowsWhenChecked()
    {
        Assert.AreEqual(4294967295u, NumericFamilyFunctions.Add(4294967294u, 1u));
        if (IsArithmeticChecked())
        {
            Assert.ThrowsExactly<OverflowException>(() => NumericFamilyFunctions.Add(4294967295u, 1u));
        }
        else
        {
            Assert.AreEqual(0u, NumericFamilyFunctions.Add(4294967295u, 1u));
        }
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void MaskedNarrowingAndToInt32NeverThrow()
    {
        Assert.AreEqual((short)-32768, NumericFamilyFunctions.ToInt16(32768));
        Assert.AreEqual((byte)255, NumericFamilyFunctions.ToUint8(-1));
        Assert.AreEqual(4294967295u, NumericFamilyFunctions.ToUint32(-1));
        Assert.AreEqual(-559038737, NumericFamilyFunctions.Or(0xdeadbeefu));
    }
}
