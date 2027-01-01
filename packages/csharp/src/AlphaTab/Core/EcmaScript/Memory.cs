using System;
using System.Runtime.CompilerServices;

namespace AlphaTab.Core.EcmaScript;

/// <summary>
/// The array checks the index of the last byte of every number, so nothing outside of it can be touched.
/// </summary>
internal partial class Memory
{
    private const MethodImplOptions Inline = MethodImplOptions.AggressiveInlining;

    public static byte[] Create(int byteLength) => new byte[byteLength];
    public static byte[] Wrap(byte[] bytes) => bytes;

    public static void Copy(byte[] source, int from, byte[] target, int to, int count) =>
        System.Buffer.BlockCopy(source, from, target, to, count);

    [MethodImpl(Inline)]
    private static ref T At<T>(byte[] block, int index, int size) =>
        ref Unsafe.As<byte, T>(ref Unsafe.Subtract(ref block[index * size + size - 1], size - 1));

    [MethodImpl(Inline)]
    public static byte Uint8At(byte[] block, int index) => block[index];

    [MethodImpl(Inline)]
    public static void SetUint8At(byte[] block, int index, byte value) => block[index] = value;

    [MethodImpl(Inline)]
    public static short Int16At(byte[] block, int index) => At<short>(block, index, 2);

    [MethodImpl(Inline)]
    public static void SetInt16At(byte[] block, int index, short value) => At<short>(block, index, 2) = value;

    [MethodImpl(Inline)]
    public static int Int32At(byte[] block, int index) => At<int>(block, index, 4);

    [MethodImpl(Inline)]
    public static void SetInt32At(byte[] block, int index, int value) => At<int>(block, index, 4) = value;

    [MethodImpl(Inline)]
    public static float Float32At(byte[] block, int index) => At<float>(block, index, 4);

    [MethodImpl(Inline)]
    public static void SetFloat32At(byte[] block, int index, float value) => At<float>(block, index, 4) = value;

    [MethodImpl(Inline)]
    public static double Float64At(byte[] block, int index) => At<double>(block, index, 8);

    [MethodImpl(Inline)]
    public static void SetFloat64At(byte[] block, int index, double value) => At<double>(block, index, 8) = value;

    [MethodImpl(Inline)]
    public static int FloatToBits(float value) => Unsafe.As<float, int>(ref value);

    [MethodImpl(Inline)]
    public static float BitsToFloat(int bits) => Unsafe.As<int, float>(ref bits);

    [MethodImpl(Inline)]
    public static int HighBits(double value) => unchecked((int)(BitConverter.DoubleToInt64Bits(value) >> 32));

    [MethodImpl(Inline)]
    public static int LowBits(double value) => unchecked((int)BitConverter.DoubleToInt64Bits(value));

    [MethodImpl(Inline)]
    public static double BitsToDouble(int high, int low) =>
        BitConverter.Int64BitsToDouble(unchecked(((long)high << 32) | (uint)low));
}
