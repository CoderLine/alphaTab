/**
 * Thrown by {@link PacketBitReader} when a read needs more bits than the packet holds
 * (the Vorbis end-of-packet condition, spec §2.1.4).
 */
export class EndOfPacketError extends Error {
    constructor() {
        super('Vorbis: end of packet');
    }
}

/**
 * LSB-first bit reader over one packet (Vorbis I spec §2.1) that reports the end-of-packet
 * condition instead of returning zero bits past the end.
 */
export class PacketBitReader {
    private readonly _data: Uint8Array;
    private readonly _bitLength: number;
    private _bitPos: number = 0;

    constructor(data: Uint8Array) {
        this._data = data;
        this._bitLength = data.length * 8;
    }

    get bitPosition(): number {
        return this._bitPos;
    }

    /** Moves the read position to an absolute bit offset. */
    seek(bit: number): void {
        this._bitPos = bit;
    }

    get bitsLeft(): number {
        return this._bitLength - this._bitPos;
    }

    /** Reads `n` (0–32) bits as an unsigned integer; throws {@link EndOfPacketError} if fewer remain. */
    readBits(n: number): number {
        if (n === 0) {
            return 0;
        }
        if (this._bitPos + n > this._bitLength) {
            throw new EndOfPacketError();
        }
        let value = 0;
        let scale = 1;
        let remaining = n;
        while (remaining > 0) {
            const byte = this._data[this._bitPos >>> 3];
            const bitInByte = this._bitPos & 7;
            const take = Math.min(8 - bitInByte, remaining);
            const bits = (byte >>> bitInByte) & ((1 << take) - 1);
            value += bits * scale;
            scale *= 1 << take;
            remaining -= take;
            this._bitPos += take;
        }
        return value;
    }

    readBit(): number {
        if (this._bitPos >= this._bitLength) {
            throw new EndOfPacketError();
        }
        const bit = (this._data[this._bitPos >>> 3] >>> (this._bitPos & 7)) & 1;
        this._bitPos++;
        return bit;
    }

    readFlag(): boolean {
        return this.readBit() !== 0;
    }
}

/** LSB-first bit writer producing Vorbis-packed bytes (spec §2.1); the last byte is zero-padded. */
export class PacketBitWriter {
    private _buf: Uint8Array = new Uint8Array(256);
    private _bitPos: number = 0;

    get bitLength(): number {
        return this._bitPos;
    }

    /** Writes the low `n` (0–32) bits of the unsigned integer `value`, least significant first. */
    writeBits(value: number, n: number): void {
        let v = value;
        let remaining = n;
        this._ensure(n);
        while (remaining > 0) {
            const bitInByte = this._bitPos & 7;
            const take = Math.min(8 - bitInByte, remaining);
            const bits = v % (1 << take);
            this._buf[this._bitPos >>> 3] |= bits << bitInByte;
            v = Math.floor(v / (1 << take));
            remaining -= take;
            this._bitPos += take;
        }
    }

    writeFlag(flag: boolean): void {
        this.writeBits(flag ? 1 : 0, 1);
    }

    /** Appends bits `[startBit, endBit)` of `source`. */
    copyBits(source: Uint8Array, startBit: number, endBit: number): void {
        const reader = new PacketBitReader(source);
        reader.seek(startBit);
        let remaining = endBit - startBit;
        while (remaining > 0) {
            const n = Math.min(24, remaining);
            this.writeBits(reader.readBits(n), n);
            remaining -= n;
        }
    }

    toBytes(): Uint8Array {
        return this._buf.slice(0, (this._bitPos + 7) >>> 3);
    }

    private _ensure(extraBits: number): void {
        const needed = ((this._bitPos + extraBits + 7) >>> 3) + 1;
        if (needed > this._buf.length) {
            const grown = new Uint8Array(Math.max(needed, this._buf.length * 2));
            grown.set(this._buf);
            this._buf = grown;
        }
    }
}

/** Vorbis `ilog` (spec §9.2.1): position of the highest set bit, `ilog(0) = 0`. */
export function ilog(n: number): number {
    let v = 0;
    let x = n;
    while (x > 0) {
        v++;
        x = Math.floor(x / 2);
    }
    return v;
}
