using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Runtime;

[Microsoft.VisualStudio.TestTools.UnitTesting.TestClass]
public class TypedArrayTests
{
    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void SetCopiesWithOptionalOffset()
    {
        var a = new Float64Array(4);
        a.Set(new Float64Array(new double[] { 1, 2 }));
        a.Set(new Float64Array(new double[] { 3, 4 }), 2);
        Assert.AreEqual("1,2,3,4", a.Join());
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
}
