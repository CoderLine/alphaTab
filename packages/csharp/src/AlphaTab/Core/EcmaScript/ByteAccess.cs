using System;
using System.Runtime.InteropServices;

namespace AlphaTab.Core.EcmaScript;

/// <summary>
/// Endian-aware primitive reads and writes on a byte array, shared by <see cref="DataView"/> and
/// the typed arrays aliasing an <see cref="ArrayBuffer"/>.
/// </summary>
internal static class ByteAccess
{
    [StructLayout(LayoutKind.Explicit)]
    private struct FloatBits
    {
        [FieldOffset(0)]
        public float Float;

        [FieldOffset(0)]
        public int Int;
    }

    public static ushort ReadUInt16(byte[] b, int i, bool le)
    {
        return le ? (ushort)(b[i] | (b[i + 1] << 8)) : (ushort)((b[i] << 8) | b[i + 1]);
    }

    public static short ReadInt16(byte[] b, int i, bool le)
    {
        return (short)ReadUInt16(b, i, le);
    }

    public static uint ReadUInt32(byte[] b, int i, bool le)
    {
        return le
            ? (uint)(b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24))
            : (uint)((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
    }

    public static int ReadInt32(byte[] b, int i, bool le)
    {
        return (int)ReadUInt32(b, i, le);
    }

    public static float ReadFloat32(byte[] b, int i, bool le)
    {
        var bits = new FloatBits { Int = ReadInt32(b, i, le) };
        return bits.Float;
    }

    public static double ReadFloat64(byte[] b, int i, bool le)
    {
        var lo = ReadUInt32(b, le ? i : i + 4, le);
        var hi = ReadUInt32(b, le ? i + 4 : i, le);
        return BitConverter.Int64BitsToDouble((long)(((ulong)hi << 32) | lo));
    }

    public static void WriteUInt16(byte[] b, int i, ushort v, bool le)
    {
        if (le)
        {
            b[i] = (byte)v;
            b[i + 1] = (byte)(v >> 8);
        }
        else
        {
            b[i] = (byte)(v >> 8);
            b[i + 1] = (byte)v;
        }
    }

    public static void WriteInt16(byte[] b, int i, short v, bool le)
    {
        WriteUInt16(b, i, (ushort)v, le);
    }

    public static void WriteUInt32(byte[] b, int i, uint v, bool le)
    {
        if (le)
        {
            b[i] = (byte)v;
            b[i + 1] = (byte)(v >> 8);
            b[i + 2] = (byte)(v >> 16);
            b[i + 3] = (byte)(v >> 24);
        }
        else
        {
            b[i] = (byte)(v >> 24);
            b[i + 1] = (byte)(v >> 16);
            b[i + 2] = (byte)(v >> 8);
            b[i + 3] = (byte)v;
        }
    }

    public static void WriteInt32(byte[] b, int i, int v, bool le)
    {
        WriteUInt32(b, i, (uint)v, le);
    }

    public static void WriteFloat32(byte[] b, int i, float v, bool le)
    {
        var bits = new FloatBits { Float = v };
        WriteInt32(b, i, bits.Int, le);
    }

    public static void WriteFloat64(byte[] b, int i, double v, bool le)
    {
        var bits = (ulong)BitConverter.DoubleToInt64Bits(v);
        WriteUInt32(b, le ? i : i + 4, (uint)bits, le);
        WriteUInt32(b, le ? i + 4 : i, (uint)(bits >> 32), le);
    }
}
