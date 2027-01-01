import type { ArrayBuffer } from 'src/core/ecmaScript/ArrayBuffer';
import { Memory } from 'src/core/ecmaScript/Memory';
import { Numbers } from 'src/core/Numbers';
import { Positions } from 'src/core/Positions';

/**
 * Reads and writes numbers at any byte position of an {@link ArrayBuffer} and in both byte orders, as ECMA-262 (25.3)
 * defines it. Without `littleEndian` the most significant byte comes first.
 * @internal
 */
export class DataView {
    public readonly buffer: ArrayBuffer;
    private readonly _start: int32;
    private readonly _count: int32;

    public constructor(buffer: ArrayBuffer, byteOffset: number = 0, byteLength: number | undefined = undefined) {
        const offset = Positions.toIndex(byteOffset);
        buffer.checkAttached();
        const start: int32 = Positions.toLength(offset, buffer.intByteLength);
        const rest: int32 = buffer.intByteLength - start;
        this.buffer = buffer;
        this._start = start;
        this._count = byteLength === undefined ? rest : Positions.toLength(byteLength, rest);
    }

    public get byteOffset(): number {
        this.buffer.checkAttached();
        return this._start;
    }

    public get byteLength(): number {
        this.buffer.checkAttached();
        return this._count;
    }

    /** The position of a number of `size` bytes in the buffer. */
    private _at(byteOffset: number, size: int32): int32 {
        const offset = Positions.toIndex(byteOffset);
        this.buffer.checkAttached();
        if (offset + size > this._count) {
            throw new RangeError('Offset is outside the bounds of the DataView');
        }
        return this._start + (Math.trunc(offset) as int32);
    }

    private _read16(at: int32, littleEndian: boolean): int32 {
        const a: int32 = Memory.uint8At(this.buffer.block, at);
        const b: int32 = Memory.uint8At(this.buffer.block, at + 1);
        return littleEndian ? a | (b << 8) : (a << 8) | b;
    }

    private _read32(at: int32, littleEndian: boolean): int32 {
        const a: int32 = this._read16(at, littleEndian);
        const b: int32 = this._read16(at + 2, littleEndian);
        return littleEndian ? a | (b << 16) : (a << 16) | b;
    }

    private _write16(at: int32, value: int32, littleEndian: boolean): void {
        Memory.setUint8At(this.buffer.block, littleEndian ? at : at + 1, (value & 0xff) as uint8);
        Memory.setUint8At(this.buffer.block, littleEndian ? at + 1 : at, ((value >> 8) & 0xff) as uint8);
    }

    private _write32(at: int32, value: int32, littleEndian: boolean): void {
        this._write16(littleEndian ? at : at + 2, value, littleEndian);
        this._write16(littleEndian ? at + 2 : at, value >> 16, littleEndian);
    }

    public getUint8(byteOffset: number): number {
        return Memory.uint8At(this.buffer.block, this._at(byteOffset, 1));
    }

    public getInt8(byteOffset: number): number {
        const value: int32 = Memory.uint8At(this.buffer.block, this._at(byteOffset, 1));
        return (value << 24) >> 24;
    }

    public getUint16(byteOffset: number, littleEndian: boolean = false): number {
        return this._read16(this._at(byteOffset, 2), littleEndian);
    }

    public getInt16(byteOffset: number, littleEndian: boolean = false): number {
        return (this._read16(this._at(byteOffset, 2), littleEndian) << 16) >> 16;
    }

    public getInt32(byteOffset: number, littleEndian: boolean = false): number {
        return this._read32(this._at(byteOffset, 4), littleEndian);
    }

    public getUint32(byteOffset: number, littleEndian: boolean = false): number {
        return this._read32(this._at(byteOffset, 4), littleEndian) >>> 0;
    }

    public getFloat32(byteOffset: number, littleEndian: boolean = false): number {
        return Memory.bitsToFloat(this._read32(this._at(byteOffset, 4), littleEndian));
    }

    public getFloat64(byteOffset: number, littleEndian: boolean = false): number {
        const at: int32 = this._at(byteOffset, 8);
        const a: int32 = this._read32(at, littleEndian);
        const b: int32 = this._read32(at + 4, littleEndian);
        return littleEndian ? Memory.bitsToDouble(b, a) : Memory.bitsToDouble(a, b);
    }

    public setUint8(byteOffset: number, value: number): void {
        Memory.setUint8At(this.buffer.block, this._at(byteOffset, 1), (Numbers.toInt32(value) & 0xff) as uint8);
    }

    public setInt8(byteOffset: number, value: number): void {
        this.setUint8(byteOffset, value);
    }

    public setUint16(byteOffset: number, value: number, littleEndian: boolean = false): void {
        this._write16(this._at(byteOffset, 2), Numbers.toInt32(value), littleEndian);
    }

    public setInt16(byteOffset: number, value: number, littleEndian: boolean = false): void {
        this._write16(this._at(byteOffset, 2), Numbers.toInt32(value), littleEndian);
    }

    public setInt32(byteOffset: number, value: number, littleEndian: boolean = false): void {
        this._write32(this._at(byteOffset, 4), Numbers.toInt32(value), littleEndian);
    }

    public setUint32(byteOffset: number, value: number, littleEndian: boolean = false): void {
        this._write32(this._at(byteOffset, 4), Numbers.toInt32(value), littleEndian);
    }

    public setFloat32(byteOffset: number, value: number, littleEndian: boolean = false): void {
        this._write32(this._at(byteOffset, 4), Memory.floatToBits(Math.fround(value) as float32), littleEndian);
    }

    public setFloat64(byteOffset: number, value: number, littleEndian: boolean = false): void {
        const at: int32 = this._at(byteOffset, 8);
        this._write32(littleEndian ? at : at + 4, Memory.lowBits(value), littleEndian);
        this._write32(littleEndian ? at + 4 : at, Memory.highBits(value), littleEndian);
    }
}
