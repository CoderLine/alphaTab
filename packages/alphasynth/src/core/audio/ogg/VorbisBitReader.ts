/**
 * LSB-first bit reader for Vorbis packet data (Vorbis I spec §2.1–2.2).
 *
 * Vorbis packs bits from the least-significant bit to the most-significant bit
 * within each byte — the opposite of most binary formats. This reader maintains
 * a 24-bit accumulator so that reads up to 24 bits wide are handled in one step,
 * which is safe with JavaScript's 32-bit bitwise operators.
 *
 * A separate 15-bit peek buffer allows the codebook fast-table decoder to inspect
 * bits without consuming them, then consume only as many as the matched codeword
 * requires (see `peekBits` / `consumeBits`).
 *
 * Reads past the end of the packet return zero bits. One reader serves every packet of a stream
 * through {@link reset}.
 *
 * @internal
 */
export class VorbisBitReader {
    private _data: Uint8Array;
    private _bytePos: int32 = 0;
    /** One past the last byte of the packet in `_data`. */
    private _end: int32 = 0;
    /** The buffered bits as signed 32-bit integer, bit 0 is the next one. */
    private _bitBuf: int32 = 0;
    private _bitsInBuf: int32 = 0;

    constructor(data: Uint8Array) {
        this._data = data;
        this._end = data.length | 0;
    }

    /**
     * Positions the reader at the first bit of the `length` bytes at `offset` of `data`.
     */
    reset(data: Uint8Array, offset: number, length: number): void {
        this._data = data;
        this._bytePos = offset | 0;
        this._end = (offset + length) | 0;
        this._bitBuf = 0;
        this._bitsInBuf = 0;
    }

    /**
     * Returns the position of the highest set bit in n (Vorbis `ilog` function, spec §3.2.1).
     * `ilog(0)` = 0, `ilog(1)` = 1, `ilog(255)` = 8, `ilog(256)` = 9.
     */
    static ilog(n: number): number {
        let v = 0;
        let x = n;
        while (x > 0) {
            v++;
            x = x >>> 1;
        }
        return v;
    }

    /**
     * Reads n bits (0–32) from the stream in LSB-first order.
     *
     * JavaScript bitwise operators work on signed 32-bit integers, so
     * `1 << 32` wraps to 1 and `x >>> 32` is a no-op.  For n=32 we
     * use the special-case mask `0xFFFFFFFF` and clear the buffer
     * explicitly instead of shifting.
     *
     * @param n Number of bits to read (must be in [0, 32]).
     * @returns The decoded unsigned integer value.
     */
    readBits(n: number): number {
        if (n === 0) {
            return 0;
        }
        const bits: int32 = n | 0;
        this._refill(bits);
        if (bits === 32) {
            const fullWord = this._bitBuf >>> 0;
            this._bitBuf = 0;
            this._bitsInBuf -= 32;
            return fullWord;
        }
        const val: int32 = this._bitBuf & ((1 << bits) - 1);
        this._bitBuf = (this._bitBuf >>> bits) | 0;
        this._bitsInBuf -= bits;
        return val;
    }

    /**
     * Returns up to 15 bits from the stream without consuming them.
     * Must be followed by `consumeBits(len)` to advance the cursor.
     *
     * @param n Number of bits to peek (must be in [1, 15]).
     * @returns The next n bits as an unsigned integer (LSB-first).
     */
    peekBits(n: int32): int32 {
        this._refill(n);
        return this._bitBuf & ((1 << n) - 1);
    }

    /**
     * Advances the cursor by n bits, discarding them.
     * Call this after `peekBits` to consume the inspected bits.
     *
     * @param n Number of bits to consume (must not exceed bits in buffer).
     */
    consumeBits(n: int32): void {
        this._bitBuf = (this._bitBuf >>> n) | 0;
        this._bitsInBuf -= n;
    }

    /**
     * Reads a single bit as a boolean flag.
     *
     * @returns True if the bit is 1, false if 0.
     */
    readFlag(): boolean {
        return this.readBits(1) !== 0;
    }

    /**
     * Reads n bits and sign-extends to a signed integer.
     *
     * @param n Number of bits (must be in [1, 24]).
     * @returns Signed integer value.
     */
    readSignedBits(n: number): number {
        const raw = this.readBits(n);
        // Sign-extend: if the top bit is set, extend with 1s.
        const shift = 32 - n;
        return (raw << shift) >> shift;
    }

    /**
     * Discards any remaining bits in the current byte, aligning to the next byte boundary.
     * Used after reading fixed-size packet headers (e.g. the 7-byte Vorbis header prefix).
     */
    alignToByte(): void {
        const rem: int32 = this._bitsInBuf % 8;
        if (rem !== 0) {
            this._bitBuf = (this._bitBuf >>> rem) | 0;
            this._bitsInBuf -= rem;
        }
    }

    /** True when all bits in the packet have been consumed. */
    get isEof(): boolean {
        return this._bitsInBuf === 0 && this._bytePos >= this._end;
    }

    /** Refills `_bitBuf` until it holds at least `n` bits (max 24). */
    private _refill(n: int32): void {
        const length: int32 = this._end;
        while (this._bitsInBuf < n && this._bytePos < length) {
            this._bitBuf = this._bitBuf | (this._data[this._bytePos++] << this._bitsInBuf);
            this._bitsInBuf += 8;
        }
    }
}
