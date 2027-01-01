/**
 * @internal
 */
export class TypeConversions {
    public static bytesToFloat64LE(bytes: Uint8Array): number {
        return new DataView(bytes.buffer, bytes.byteOffset).getFloat64(0, true);
    }

    public static bytesToFloat32LE(bytes: Uint8Array): number {
        return new DataView(bytes.buffer, bytes.byteOffset).getFloat32(0, true);
    }

    public static float32BEToBytes(v: number): Uint8Array {
        const bytes = new Uint8Array(4);
        new DataView(bytes.buffer).setFloat32(0, v);
        return bytes;
    }

    public static int32ToUint16(v: number): number {
        return v & 0xffff;
    }

    public static int32ToInt16(v: number): number {
        return (v << 16) >> 16;
    }

    public static int32ToUint32(v: number): number {
        return v >>> 0;
    }
}
