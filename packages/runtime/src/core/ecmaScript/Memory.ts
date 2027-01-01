/**
 * What the platform supplies for {@link ArrayBuffer}, typed arrays and {@link DataView}: blocks of raw bytes, and the
 * bits of floating point numbers. Numbers are stored in little-endian byte order.
 *
 * The index of the `...At` methods counts numbers of their own size: `float32At(block, 3)` reads the bytes 12 to 15.
 * The caller ensures that the index is inside.
 * @partial
 * @internal
 */
export class Memory {
    /** @target web */
    private static _view(block: NativeArray<uint8>): DataView {
        const bytes = block as Uint8Array;
        return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }

    /**
     * All `NaN` are stored with the same bits. The engine keeps different ones, depending on how it holds the value.
     * @target web
     */
    private static _uniqueNaN(value: number): number {
        return Number.isNaN(value) ? Number.NaN : value;
    }

    /**
     * A block of zeros.
     * @target web
     * @partial
     */
    public static create(byteLength: int32): NativeArray<uint8> {
        return new Uint8Array(byteLength);
    }

    /**
     * The block that shares its memory with an array of bytes. The browser copies a plain array.
     * @target web
     * @partial
     */
    public static wrap(bytes: NativeArray<uint8>): NativeArray<uint8> {
        return bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
    }

    /**
     * Copies `count` bytes. Both ranges may overlap.
     * @target web
     * @partial
     */
    public static copy(
        source: NativeArray<uint8>,
        from: int32,
        target: NativeArray<uint8>,
        to: int32,
        count: int32
    ): void {
        (target as Uint8Array).set((source as Uint8Array).subarray(from, from + count), to);
    }

    /**
     * @target web
     * @partial
     */
    public static uint8At(block: NativeArray<uint8>, index: int32): uint8 {
        return Memory._view(block).getUint8(index);
    }

    /**
     * @target web
     * @partial
     */
    public static setUint8At(block: NativeArray<uint8>, index: int32, value: uint8): void {
        Memory._view(block).setUint8(index, value);
    }

    /**
     * @target web
     * @partial
     */
    public static int16At(block: NativeArray<uint8>, index: int32): int16 {
        return Memory._view(block).getInt16(index * 2, true);
    }

    /**
     * @target web
     * @partial
     */
    public static setInt16At(block: NativeArray<uint8>, index: int32, value: int16): void {
        Memory._view(block).setInt16(index * 2, value, true);
    }

    /**
     * @target web
     * @partial
     */
    public static int32At(block: NativeArray<uint8>, index: int32): int32 {
        return Memory._view(block).getInt32(index * 4, true);
    }

    /**
     * @target web
     * @partial
     */
    public static setInt32At(block: NativeArray<uint8>, index: int32, value: int32): void {
        Memory._view(block).setInt32(index * 4, value, true);
    }

    /**
     * @target web
     * @partial
     */
    public static float32At(block: NativeArray<uint8>, index: int32): float32 {
        return Memory._view(block).getFloat32(index * 4, true);
    }

    /**
     * @target web
     * @partial
     */
    public static setFloat32At(block: NativeArray<uint8>, index: int32, value: float32): void {
        Memory._view(block).setFloat32(index * 4, Memory._uniqueNaN(value), true);
    }

    /**
     * @target web
     * @partial
     */
    public static float64At(block: NativeArray<uint8>, index: int32): number {
        return Memory._view(block).getFloat64(index * 8, true);
    }

    /**
     * @target web
     * @partial
     */
    public static setFloat64At(block: NativeArray<uint8>, index: int32, value: number): void {
        Memory._view(block).setFloat64(index * 8, Memory._uniqueNaN(value), true);
    }

    /**
     * The bits of a number with 32 bits.
     * @target web
     * @partial
     */
    public static floatToBits(value: float32): int32 {
        const bits = new DataView(new ArrayBuffer(4));
        bits.setFloat32(0, value);
        return bits.getInt32(0);
    }

    /**
     * @target web
     * @partial
     */
    public static bitsToFloat(bits: int32): float32 {
        const value = new DataView(new ArrayBuffer(4));
        value.setInt32(0, bits);
        return value.getFloat32(0);
    }

    /**
     * The upper 32 bits of a number with 64 bits: sign, exponent and the start of the mantissa.
     * @target web
     * @partial
     */
    public static highBits(value: number): int32 {
        const bits = new DataView(new ArrayBuffer(8));
        bits.setFloat64(0, value);
        return bits.getInt32(0);
    }

    /**
     * The lower 32 bits of a number with 64 bits.
     * @target web
     * @partial
     */
    public static lowBits(value: number): int32 {
        const bits = new DataView(new ArrayBuffer(8));
        bits.setFloat64(0, value);
        return bits.getInt32(4);
    }

    /**
     * @target web
     * @partial
     */
    public static bitsToDouble(high: int32, low: int32): number {
        const value = new DataView(new ArrayBuffer(8));
        value.setInt32(0, high);
        value.setInt32(4, low);
        return value.getFloat64(0);
    }
}
