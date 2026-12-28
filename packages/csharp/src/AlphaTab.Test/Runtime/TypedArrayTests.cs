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
            Assert.AreEqual(-1.0, a[1.7]);
            a[2.9] = -7;
            Assert.AreEqual(-7.0, a[2]);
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
        Assert.AreEqual(-2.25, doubles[0.5]);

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
    public void GetAtSetAtOnOwnArrays()
    {
        var shorts = new Int16Array(new short[] { 1, 2, 3, 4 });
        var shortSub = shorts.Subarray(1, 3);
        shortSub.SetAt(1, -12345);
        Assert.AreEqual<short>(-12345, shortSub.GetAt(1));
        Assert.AreEqual(-12345.0, shorts[2]);
        Assert.AreEqual<short>(2, shortSub.GetAt(0));

        var ints = new Int32Array(new[] { 10, 20, 30 }).Subarray(2);
        ints.SetAt(0, int.MinValue);
        Assert.AreEqual<int>(-2147483648, ints.GetAt(0));

        var floats = new Float32Array(new float[] { 1, 2, 3 }).Subarray(1);
        floats.SetAt(1, 0.1f);
        Assert.AreEqual<float>(0.1f, floats.GetAt(1));
        Assert.AreEqual(0.10000000149011612, floats[1]);

        var doubles = new Float64Array(new double[] { 1, 2, 3 }).Subarray(1, 2);
        doubles.SetAt(0, System.Math.PI);
        Assert.AreEqual<double>(3.141592653589793, doubles.GetAt(0));

        var bytes = new Uint8Array(new byte[] { 9, 8, 7, 6 }).Subarray(1);
        bytes.SetAt(2, 255);
        Assert.AreEqual<byte>(8, bytes.GetAt(0));
        Assert.AreEqual<byte>(255, bytes.GetAt(2));

        var ushorts = new Uint16Array(3);
        ushorts.SetAt(2, 65535);
        Assert.AreEqual<ushort>(65535, ushorts.GetAt(2));
        Assert.AreEqual(65535.0, ushorts[2.0]);

        var uints = new Uint32Array(3);
        uints.SetAt(0, 4294967295);
        Assert.AreEqual<uint>(4294967295, uints.GetAt(0));
        Assert.AreEqual(4294967295.0, uints[0.0]);
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void GetAtSetAtOnByteViewsAreSeenThroughOtherViews()
    {
        var buffer = new ArrayBuffer(40);
        var raw = new Uint8Array(buffer);

        var shorts = new Int16Array(buffer, 2, 2);
        shorts.SetAt(0, -2);
        shorts.SetAt(1, 0x1234);
        Assert.AreEqual<byte>(0xFE, raw.GetAt(2));
        Assert.AreEqual<byte>(0xFF, raw.GetAt(3));
        Assert.AreEqual<byte>(0x34, raw.GetAt(4));
        Assert.AreEqual<byte>(0x12, raw.GetAt(5));
        Assert.AreEqual<short>(-2, new Int16Array(buffer).GetAt(1));
        raw.SetAt(4, 0x80);
        raw.SetAt(5, 0x7F);
        Assert.AreEqual<short>(32640, shorts.GetAt(1));

        var ints = new Int32Array(buffer, 4, 2);
        ints.SetAt(1, -559038737);
        Assert.AreEqual<byte>(0xEF, raw.GetAt(8));
        Assert.AreEqual<byte>(0xDE, raw.GetAt(11));
        Assert.AreEqual(3735928559.0, new DataView(buffer).GetUint32(8, true));
        raw.SetAt(8, 1);
        raw.SetAt(9, 2);
        raw.SetAt(10, 3);
        raw.SetAt(11, 0x84);
        Assert.AreEqual<int>(-2080177663, ints.GetAt(1));

        var floats = new Float32Array(buffer, 12, 2);
        floats.SetAt(0, 1.5f);
        Assert.AreEqual<byte>(0x00, raw.GetAt(12));
        Assert.AreEqual<byte>(0x00, raw.GetAt(13));
        Assert.AreEqual<byte>(0xC0, raw.GetAt(14));
        Assert.AreEqual<byte>(0x3F, raw.GetAt(15));
        raw.SetAt(16, 0xDB);
        raw.SetAt(17, 0x0F);
        raw.SetAt(18, 0x49);
        raw.SetAt(19, 0x40);
        Assert.AreEqual<double>(3.1415927410125732, floats.GetAt(1));
        Assert.AreEqual(1.5, new Float32Array(buffer, 8, 3)[1]);
        floats.SetAt(1, -0.5f);
        Assert.AreEqual<byte>(0x00, raw.GetAt(18));
        Assert.AreEqual<byte>(0xBF, raw.GetAt(19));
        Assert.AreEqual<float>(1.5f, floats.GetAt(0));

        var doubles = new Float64Array(buffer, 24, 2);
        doubles.SetAt(0, -2.25);
        Assert.AreEqual<byte>(0x00, raw.GetAt(29));
        Assert.AreEqual<byte>(0x02, raw.GetAt(30));
        Assert.AreEqual<byte>(0xC0, raw.GetAt(31));
        new DataView(buffer).SetFloat64(32, 3.141592653589793, true);
        Assert.AreEqual<double>(3.141592653589793, doubles.GetAt(1));
        Assert.AreEqual(-2.25, new Float64Array(buffer, 16, 2)[1]);
        doubles.SetAt(1, 0.5);
        Assert.AreEqual<byte>(0xE0, raw.GetAt(38));
        Assert.AreEqual<byte>(0x3F, raw.GetAt(39));
        Assert.AreEqual<double>(-2.25, doubles.GetAt(0));

        var shortTail = new Int16Array(buffer, 38, 1);
        shortTail.SetAt(0, -32768);
        Assert.AreEqual<byte>(0x00, raw.GetAt(38));
        Assert.AreEqual<byte>(0x80, raw.GetAt(39));
        Assert.AreEqual<short>(-32768, new Int16Array(buffer).GetAt(19));
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void ByteViewSubarraysKeepOffsets()
    {
        var buffer = new ArrayBuffer(24);
        var raw = new Uint8Array(buffer);
        var shorts = new Int16Array(buffer, 2, 8).Subarray(3, 5);
        shorts.SetAt(1, 0x0102);
        Assert.AreEqual<byte>(0x02, raw.GetAt(10));
        Assert.AreEqual<byte>(0x01, raw.GetAt(11));

        var bytes = new Uint8Array(buffer, 3, 9).Subarray(2, 7);
        Assert.AreEqual(5.0, bytes.ByteOffset);
        Assert.AreEqual(5.0, bytes.Length);
        Assert.AreEqual(5, bytes.IntLength);
        bytes.SetAt(4, 0xAB);
        Assert.AreEqual<byte>(0xAB, raw.GetAt(9));
        Assert.AreEqual(171.0, raw[9.0]);
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void ByteViewAccessOutsideViewThrows()
    {
        var buffer = new ArrayBuffer(32);
        var shorts = new Int16Array(buffer, 2, 2);
        var ints = new Int32Array(buffer, 4, 2);
        var floats = new Float32Array(buffer, 4, 2);
        var doubles = new Float64Array(buffer, 8, 2);
        Assert.ThrowsExactly<IndexOutOfRangeException>(() => shorts.GetAt(2));
        Assert.ThrowsExactly<IndexOutOfRangeException>(() => shorts.GetAt(-1));
        Assert.ThrowsExactly<IndexOutOfRangeException>(() => shorts.SetAt(2, 1));
        Assert.ThrowsExactly<IndexOutOfRangeException>(() => ints.GetAt(2));
        Assert.ThrowsExactly<IndexOutOfRangeException>(() => floats.SetAt(-1, 1f));
        Assert.ThrowsExactly<IndexOutOfRangeException>(() => doubles.GetAt(2));
        Assert.ThrowsExactly<IndexOutOfRangeException>(() => doubles[2]);
        Assert.ThrowsExactly<IndexOutOfRangeException>(() => doubles[2.0]);
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void IntLengthMatchesLength()
    {
        var buffer = new ArrayBuffer(32);
        Assert.AreEqual(3, new Int16Array(buffer, 2, 3).IntLength);
        Assert.AreEqual(16, new Int16Array(buffer).IntLength);
        Assert.AreEqual(7, new Int32Array(buffer, 4).IntLength);
        Assert.AreEqual(2, new Float32Array(new float[] { 1, 2, 3, 4 }).Subarray(1, 3).IntLength);
        Assert.AreEqual(3, new Float64Array(buffer, 8).IntLength);
        Assert.AreEqual(0, new Float64Array(0).IntLength);
        var bytes = new Uint8Array(buffer, 3, 29);
        Assert.AreEqual(29, bytes.IntLength);
        Assert.AreEqual(29.0, bytes.Length);
        Assert.AreEqual(3.0, bytes.ByteOffset);
        Assert.AreEqual(5, new Uint16Array(5).IntLength);
        Assert.AreEqual(6, new Uint32Array(6).IntLength);
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void AsSpanAliasesStorage()
    {
        var parent = new Float32Array(new float[] { 1, 2, 3, 4, 5 });
        var ownSpan = parent.Subarray(1, 4).AsSpan();
        Assert.AreEqual(3, ownSpan.Length);
        Assert.AreEqual(2f, ownSpan[0]);
        ownSpan[2] = 40;
        Assert.AreEqual(40.0, parent[3]);
        parent[1] = 20;
        Assert.AreEqual(20f, ownSpan[0]);

        var buffer = new ArrayBuffer(40);
        var raw = new Uint8Array(buffer);
        var shortSpan = new Int16Array(buffer, 2, 3).AsSpan();
        Assert.AreEqual(3, shortSpan.Length);
        shortSpan[1] = 0x1234;
        Assert.AreEqual<byte>(0x34, raw.GetAt(4));
        Assert.AreEqual<byte>(0x12, raw.GetAt(5));
        raw.SetAt(6, 0xFF);
        raw.SetAt(7, 0xFE);
        Assert.AreEqual<short>(-257, shortSpan[2]);

        var intSpan = new Int32Array(buffer, 8, 1).AsSpan();
        intSpan[0] = -559038737;
        Assert.AreEqual(3735928559.0, new DataView(buffer).GetUint32(8, true));

        var floatView = new Float32Array(buffer, 12, 2);
        var floatSpan = floatView.AsSpan();
        floatSpan[1] = 1.5f;
        Assert.AreEqual<byte>(0xC0, raw.GetAt(18));
        Assert.AreEqual<byte>(0x3F, raw.GetAt(19));
        floatView.SetAt(0, -0.5f);
        Assert.AreEqual(-0.5f, floatSpan[0]);

        var doubleSpan = new Float64Array(buffer, 24, 2).AsSpan();
        Assert.AreEqual(2, doubleSpan.Length);
        doubleSpan[1] = -2.25;
        Assert.AreEqual<byte>(0x02, raw.GetAt(38));
        Assert.AreEqual<byte>(0xC0, raw.GetAt(39));
        Assert.AreEqual(-2.25, new Float64Array(buffer)[4]);

        var byteSpan = new Uint8Array(buffer, 5, 3).AsSpan();
        Assert.AreEqual(3, byteSpan.Length);
        byteSpan[0] = 0x77;
        Assert.AreEqual<byte>(0x77, raw.GetAt(5));

        var ushorts = new Uint16Array(2);
        ushorts.AsSpan()[1] = 65535;
        Assert.AreEqual(65535.0, ushorts[1]);
        var uints = new Uint32Array(2);
        uints.AsSpan()[0] = 4294967295;
        Assert.AreEqual(4294967295.0, uints[0]);

        Assert.AreEqual(0, new Int16Array(buffer, 40, 0).AsSpan().Length);
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void DataViewWithByteOffset()
    {
        var buffer = new ArrayBuffer(16);
        var raw = new Uint8Array(buffer);
        var view = new DataView(buffer, 3, 8);
        Assert.AreEqual(3.0, view.ByteOffset);
        Assert.AreEqual(8.0, view.ByteLength);
        view.SetUint16(1, 0xABCD, true);
        Assert.AreEqual<byte>(0xCD, raw.GetAt(4));
        Assert.AreEqual<byte>(0xAB, raw.GetAt(5));
        view.SetInt32(4, -2, false);
        Assert.AreEqual<byte>(0xFF, raw.GetAt(7));
        Assert.AreEqual<byte>(0xFE, raw.GetAt(10));
        Assert.AreEqual(-2.0, view.GetInt32(4, false));
        Assert.AreEqual(16.0, new DataView(buffer).ByteLength);
        Assert.AreEqual(13.0, new DataView(buffer, 3).ByteLength);
        Assert.ThrowsExactly<RangeError>(() => view.GetUint32(5, true));
        Assert.ThrowsExactly<RangeError>(() => new DataView(buffer, 9, 8));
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
