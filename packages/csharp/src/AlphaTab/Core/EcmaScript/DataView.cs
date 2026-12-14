using System;

namespace AlphaTab.Core.EcmaScript;

internal class DataView
{
    private readonly int _byteOffset;
    private readonly int _byteLength;

    public ArrayBuffer Buffer { get; }
    public double ByteOffset => _byteOffset;
    public double ByteLength => _byteLength;

    public DataView(ArrayBuffer buffer)
    {
        Buffer = buffer;
        _byteLength = buffer.Raw.Length;
    }

    public DataView(ArrayBuffer buffer, double byteOffset)
        : this(buffer, byteOffset, buffer.Raw.Length - byteOffset)
    {
    }

    public DataView(ArrayBuffer buffer, double byteOffset, double byteLength)
    {
        if (byteOffset < 0 || byteLength < 0 || byteOffset + byteLength > buffer.Raw.Length)
        {
            throw new RangeError("Invalid DataView length " + byteLength);
        }

        Buffer = buffer;
        _byteOffset = (int)byteOffset;
        _byteLength = (int)byteLength;
    }

    private int Position(double offset, int size)
    {
        if (offset < 0 || offset + size > _byteLength)
        {
            throw new RangeError("Offset is outside the bounds of the DataView");
        }

        return _byteOffset + (int)offset;
    }

    public double GetInt8(double offset)
    {
        return unchecked((sbyte)Buffer.Raw[Position(offset, 1)]);
    }

    public double GetUint8(double offset)
    {
        return Buffer.Raw[Position(offset, 1)];
    }

    public double GetInt16(double offset, bool littleEndian = false)
    {
        return ByteAccess.ReadInt16(Buffer.Raw, Position(offset, 2), littleEndian);
    }

    public double GetUint16(double offset, bool littleEndian = false)
    {
        return ByteAccess.ReadUInt16(Buffer.Raw, Position(offset, 2), littleEndian);
    }

    public double GetInt32(double offset, bool littleEndian = false)
    {
        return ByteAccess.ReadInt32(Buffer.Raw, Position(offset, 4), littleEndian);
    }

    public double GetUint32(double offset, bool littleEndian = false)
    {
        return ByteAccess.ReadUInt32(Buffer.Raw, Position(offset, 4), littleEndian);
    }

    public double GetFloat32(double offset, bool littleEndian = false)
    {
        return ByteAccess.ReadFloat32(Buffer.Raw, Position(offset, 4), littleEndian);
    }

    public double GetFloat64(double offset, bool littleEndian = false)
    {
        return ByteAccess.ReadFloat64(Buffer.Raw, Position(offset, 8), littleEndian);
    }

    public void SetInt8(double offset, double value)
    {
        Buffer.Raw[Position(offset, 1)] = unchecked((byte)(sbyte)(int)value);
    }

    public void SetUint8(double offset, double value)
    {
        Buffer.Raw[Position(offset, 1)] = unchecked((byte)(long)value);
    }

    public void SetInt16(double offset, double value, bool littleEndian = false)
    {
        ByteAccess.WriteInt16(Buffer.Raw, Position(offset, 2), unchecked((short)(long)value), littleEndian);
    }

    public void SetUint16(double offset, double value, bool littleEndian = false)
    {
        ByteAccess.WriteUInt16(Buffer.Raw, Position(offset, 2), unchecked((ushort)(long)value), littleEndian);
    }

    public void SetInt32(double offset, double value, bool littleEndian = false)
    {
        ByteAccess.WriteInt32(Buffer.Raw, Position(offset, 4), unchecked((int)(long)value), littleEndian);
    }

    public void SetUint32(double offset, double value, bool littleEndian = false)
    {
        ByteAccess.WriteUInt32(Buffer.Raw, Position(offset, 4), unchecked((uint)(long)value), littleEndian);
    }

    public void SetFloat32(double offset, double value, bool littleEndian = false)
    {
        ByteAccess.WriteFloat32(Buffer.Raw, Position(offset, 4), (float)value, littleEndian);
    }

    public void SetFloat64(double offset, double value, bool littleEndian = false)
    {
        ByteAccess.WriteFloat64(Buffer.Raw, Position(offset, 8), value, littleEndian);
    }
}
