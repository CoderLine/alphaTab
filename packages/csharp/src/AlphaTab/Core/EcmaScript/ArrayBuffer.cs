namespace AlphaTab.Core.EcmaScript;

public class ArrayBuffer
{
    public byte[] Raw { get; }
    public double ByteLength => Raw.Length;

    public ArrayBuffer(double size)
    {
        Raw = new byte[(int) size];
    }
    public ArrayBuffer(byte[] raw)
    {
        Raw = raw;
    }

    /// <summary>
    /// Copies the byte range [begin, end); negative indices count from the end (ECMAScript ArrayBuffer.prototype.slice).
    /// </summary>
    public ArrayBuffer Slice(double begin, double end)
    {
        var size = Raw.Length;
        var s = begin < 0 ? System.Math.Max(size + (int)begin, 0) : System.Math.Min((int)begin, size);
        var e = end < 0 ? System.Math.Max(size + (int)end, 0) : System.Math.Min((int)end, size);
        var copy = new byte[System.Math.Max(e - s, 0)];
        System.Array.Copy(Raw, s, copy, 0, copy.Length);
        return new ArrayBuffer(copy);
    }

    public ArrayBuffer Slice(double begin)
    {
        return Slice(begin, Raw.Length);
    }
}
