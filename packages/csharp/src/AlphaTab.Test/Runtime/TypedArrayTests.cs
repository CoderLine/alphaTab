using System;
using System.Threading.Tasks;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Runtime;

[Microsoft.VisualStudio.TestTools.UnitTesting.TestClass]
public class TypedArrayTests
{
    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void Float64ArrayAliasesBuffer()
    {
        var buffer = new ArrayBuffer(32);
        var a = new Float64Array(buffer, 8, 2);
        var b = new Float64Array(buffer);
        a[0] = 1.5;
        a[1] = -2.25;
        Assert.AreEqual(1.5, b[1]);
        Assert.AreEqual(-2.25, b[2]);
        Assert.AreEqual(2.0, a.Length);
        b[1] = 7;
        Assert.AreEqual(7.0, a[0]);
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void Int16AndFloat32AliasBuffer()
    {
        var buffer = new ArrayBuffer(16);
        var ints = new Int16Array(buffer, 4, 2);
        ints[0] = -2;
        ints[1] = 300;
        var bytes = new Uint8Array(buffer);
        Assert.AreEqual(254.0, bytes[4]);
        Assert.AreEqual(255.0, bytes[5]);
        Assert.AreEqual(44.0, bytes[6]);
        Assert.AreEqual(1.0, bytes[7]);

        var floats = new Float32Array(buffer, 8, 2);
        floats[1] = 0.5f;
        Assert.AreEqual(0.5, new DataView(buffer).GetFloat32(12, true));
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void SubarrayAliasesAndSliceCopies()
    {
        var a = new Float32Array(new float[] { 1, 2, 3, 4 });
        var sub = a.Subarray(1, 3);
        sub[0] = 20;
        Assert.AreEqual(20.0, a[1]);
        Assert.AreEqual(2.0, sub.Length);

        var copy = a.Slice(1, 3);
        copy[0] = 99;
        Assert.AreEqual(20.0, a[1]);
        Assert.AreEqual(3.0, a.Subarray(-2, 4)[0]);

        var bytes = new Uint8Array(new byte[] { 1, 2, 3, 4 });
        bytes.Slice(1, 3)[0] = 9;
        Assert.AreEqual(2.0, bytes[1]);
        bytes.Subarray(1, 3)[0] = 9;
        Assert.AreEqual(9.0, bytes[1]);
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void FillReturnsArrayAndSupportsRange()
    {
        var a = new Int32Array(5);
        Assert.AreSame(a, a.Fill(-1));
        Assert.AreEqual(-1.0, a[4]);
        new Float32Array(4).Fill(2, 1, 3).Fill(5, 3);
        var f = new Float64Array(4);
        f.Fill(2, 1, 3);
        CollectionAssert.AreEqual(new double[] { 0, 2, 2, 0 }, f.ToArrayForTest());
        var u = new Uint8Array(4);
        u.Fill(7, 2);
        Assert.AreEqual(7.0, u[3]);
        Assert.AreEqual(0.0, u[1]);
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void SetCopiesWithOptionalOffset()
    {
        var a = new Float64Array(4);
        a.Set(new Float64Array(new double[] { 1, 2 }));
        a.Set(new Float64Array(new double[] { 3, 4 }), 2);
        CollectionAssert.AreEqual(new double[] { 1, 2, 3, 4 }, a.ToArrayForTest());
        Assert.ThrowsExactly<RangeError>(() => a.Set(new Float64Array(3), 2));
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void DataViewReadsAndWritesAllWidths()
    {
        var view = new DataView(new ArrayBuffer(16));
        view.SetUint8(0, 200);
        Assert.AreEqual(200.0, view.GetUint8(0));
        Assert.AreEqual(-56.0, view.GetInt8(0));
        view.SetUint16(1, 0xABCD, true);
        Assert.AreEqual(0xABCD, view.GetUint16(1, true));
        Assert.AreEqual(0xCDAB, view.GetUint16(1, false));
        view.SetInt16(3, -2, false);
        Assert.AreEqual(-2.0, view.GetInt16(3, false));
        view.SetUint32(5, 0xDEADBEEF, true);
        Assert.AreEqual(3735928559.0, view.GetUint32(5, true));
        Assert.AreEqual(-559038737.0, view.GetInt32(5, true));
        view.SetFloat32(8, 1.5, true);
        Assert.AreEqual(1.5, view.GetFloat32(8, true));
        view.SetFloat64(8, System.Math.PI, false);
        Assert.AreEqual(System.Math.PI, view.GetFloat64(8, false));
        Assert.ThrowsExactly<RangeError>(() => view.GetUint32(14, true));
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public async Task PromiseRejectFaultsTask()
    {
        var ex = await Assert.ThrowsExactlyAsync<InvalidOperationException>(
            () => AlphaTab.Core.EcmaScript.Promise.Reject<int>(new InvalidOperationException("x")));
        Assert.AreEqual("x", ex.Message);
        Assert.AreEqual("AB", AlphaTab.Core.EcmaScript.String.FromCharCode(65, 66));
        Assert.AreEqual(System.Math.Sqrt(0.5), AlphaTab.Core.EcmaScript.Math.SQRT1_2, 1e-15);
    }
}

internal static class TypedArrayTestExtensions
{
    public static double[] ToArrayForTest(this Float64Array a)
    {
        var r = new double[(int)a.Length];
        for (var i = 0; i < r.Length; i++)
        {
            r[i] = a[i];
        }

        return r;
    }
}
