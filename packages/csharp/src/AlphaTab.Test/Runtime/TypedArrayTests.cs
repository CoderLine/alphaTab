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
        Assert.AreEqual(63.0, bytes[15]);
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
    public void IntIndexerMatchesDoubleIndexer()
    {
        var buffer = new ArrayBuffer(32);
        var ownShorts = new Int16Array(4);
        var viewShorts = new Int16Array(buffer, 2, 3);
        foreach (var a in new[] { ownShorts, viewShorts })
        {
            a[0] = 70000.7;
            a[1] = -1.9;
            Assert.AreEqual(4464.0, a[0.0]);
            Assert.ThrowsExactly<RangeError>(() => a[1.7]);
            a[2.9] = -7;
            Assert.AreEqual(0.0, a[2]);
        }

        var ints = new Int32Array(buffer, 12, 2);
        ints[1] = 3000000000.0;
        Assert.AreEqual(-1294967296.0, ints[1.0]);

        var floats = new Float32Array(buffer, 20, 1);
        floats[0] = 0.1;
        Assert.AreEqual(0.10000000149011612, floats[0.0]);
        Assert.AreEqual(0.10000000149011612, new Float32Array(new float[] { 0.1f })[0]);

        var doubles = new Float64Array(buffer, 24, 1);
        doubles[0] = -2.25;
        Assert.AreEqual(-2.25, doubles[0.0]);

        var bytes = new Uint8Array(buffer, 3, 4);
        bytes[0] = 300;
        bytes[1.0] = 513;
        Assert.AreEqual(44.0, bytes[0.0]);
        Assert.AreEqual(44.0, bytes[0]);
        Assert.AreEqual(1.0, bytes[1]);
        Assert.AreEqual(44.0, new Uint8Array(buffer)[3]);
        Assert.AreEqual(1.0, new Uint8Array(buffer)[4.0]);

        var ushorts = new Uint16Array(2);
        ushorts[1] = 70000;
        Assert.AreEqual(4464.0, ushorts[1.0]);

        var uints = new Uint32Array(2);
        uints[1] = -1;
        Assert.AreEqual(4294967295.0, uints[1.0]);
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void NativeArraysAreSharedNotCopied()
    {
        var file = new byte[16];
        var bytes = new Uint8Array(file);
        Assert.AreSame(file, bytes.Buffer.Raw);
        file[1] = 7;
        Assert.AreEqual(7.0, bytes[1]);
        var words = new Int32Array(bytes.Buffer, 4, 2);
        words[0] = -1;
        Assert.AreEqual(255, file[4]);

        var floats = new float[] { 1, 2, 3, 4 };
        var array = new Float32Array(floats);
        var window = array.Subarray(1);
        floats[2] = 8;
        Assert.AreEqual(8.0, window[1]);
        window[2] = 6;
        Assert.AreEqual(6f, floats[3]);
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void CreatedFromSequences()
    {
        Assert.AreEqual("1,2", new Float32Array(new System.Collections.Generic.List<int> { 1, 2 }).Join());
        Assert.AreEqual("1,2", new Int16Array(new[] { 1.5, 2 }).Join());
        Assert.AreEqual("0.5", Float32Array.From(new[] { 0.5 }).Join());
        Uint8Array converted = new byte[] { 1, 255 };
        Assert.AreEqual("1,255", converted.Join());
        var sum = 0;
        foreach (byte value in converted)
        {
            sum += value;
        }

        Assert.AreEqual(256, sum);
        Assert.AreEqual(256.0, System.Linq.Enumerable.Sum((System.Collections.Generic.IEnumerable<double>)converted));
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
