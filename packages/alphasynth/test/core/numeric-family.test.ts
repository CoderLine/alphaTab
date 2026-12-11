import { describe, expect, it } from 'vitest';

/**
 * Functions over the numeric family types (`int16`, `uint32`, `float32`, ...), whose results must
 * be identical in JavaScript, C# and Kotlin. Narrowing casts mask first, so every cast receives a
 * value that fits and keeps it (a range promise, checked by the checked C# test run).
 * @internal
 */
export class NumericFamilyFunctions {
    public static toInt8(x: int32): int8 {
        return ((x << 24) >> 24) as int8;
    }

    public static toUint8(x: int32): uint8 {
        return (x & 0xff) as uint8;
    }

    public static toInt16(x: int32): int16 {
        return ((x << 16) >> 16) as int16;
    }

    public static toUint16(x: int32): uint16 {
        return (x & 0xffff) as uint16;
    }

    public static toUint32(x: int32): uint32 {
        return x >>> 0;
    }

    public static unsignedShift(x: int32, n: int32): uint32 {
        return x >>> n;
    }

    public static and(u: uint32, mask: uint32): int32 {
        return u & mask;
    }

    public static or(u: uint32): int32 {
        return u | 0;
    }

    public static not(u: uint32): int32 {
        return ~u;
    }

    public static xor(u: uint32, v: uint32): int32 {
        return u ^ v;
    }

    public static byteOf(u: uint32, shift: int32): int32 {
        return (u >>> shift) & 0xff;
    }

    public static product(f: float32, g: float32): number {
        return f * g;
    }

    public static fround(x: number): float32 {
        return Math.fround(x) as float32;
    }

    public static storeFloat32(x: number): float32 {
        const data = new Float32Array(1);
        const k: int32 = 0;
        data[k] = x;
        return data[k];
    }

    public static storeInt16(v: int32): int16 {
        const data = new Int16Array(1);
        const k: int32 = 0;
        data[k] = v;
        return data[k];
    }

    public static storeUint8(v: int32): uint8 {
        const data = new Uint8Array(1);
        const k: int32 = 0;
        data[k] = v;
        return data[k];
    }

    public static storeUint32(v: number): uint32 {
        const data = new Uint32Array(1);
        const k: int32 = 0;
        data[k] = v;
        return data[k];
    }

    /** Writes through an `Int16Array` and a `Uint8Array` over one buffer and reads each through the other. */
    public static aliasedViews(): Array<number> {
        const buffer = new ArrayBuffer(8);
        const shorts = new Int16Array(buffer);
        const bytes = new Uint8Array(buffer);
        const zero: int32 = 0;
        const one: int32 = 1;
        const two: int32 = 2;
        shorts[zero] = -2;
        bytes[two] = 0x34;
        bytes[two + one] = 0x12;
        shorts[two] = 40000;
        const result: Array<number> = [];
        result.push(bytes[zero]);
        result.push(bytes[one]);
        result.push(shorts[one]);
        result.push(shorts[two]);
        result.push(bytes[two + two]);
        result.push(bytes[two + two + one]);
        result.push(shorts.length);
        return result;
    }

    /** An unmasked narrowing cast: a broken range promise for values outside `int16`. */
    public static narrowUnmasked(x: int32): int16 {
        return x as int16;
    }

    /** `uint32` addition, which wraps at 2^32 in C#/Kotlin and stays exact in JavaScript. */
    public static add(u: uint32, v: uint32): uint32 {
        return u + v;
    }
}

describe('numeric family edge cases', () => {
    it('masked narrowing casts', () => {
        const a: number = NumericFamilyFunctions.toInt16(32768);
        expect(a).toBe(-32768);
        const b: number = NumericFamilyFunctions.toUint8(256);
        expect(b).toBe(0);
        const c: number = NumericFamilyFunctions.toUint8(-1);
        expect(c).toBe(255);
        const d: number = NumericFamilyFunctions.toInt8(128);
        expect(d).toBe(-128);
        const e: number = NumericFamilyFunctions.toInt8(255);
        expect(e).toBe(-1);
        const f: number = NumericFamilyFunctions.toUint16(65536);
        expect(f).toBe(0);
        const g: number = NumericFamilyFunctions.toUint16(-1);
        expect(g).toBe(65535);
        const h: number = NumericFamilyFunctions.toInt16(32767);
        expect(h).toBe(32767);
    });

    it('fround against float32 typed-array stores', () => {
        const stored: number = NumericFamilyFunctions.storeFloat32(0.1);
        const rounded: number = NumericFamilyFunctions.fround(0.1);
        expect(stored).toBe(0.10000000149011612);
        expect(rounded).toBe(0.10000000149011612);
    });

    it('float32 products compute in double', () => {
        const f: float32 = NumericFamilyFunctions.fround(0.1);
        const g: float32 = NumericFamilyFunctions.fround(0.3);
        const p: number = NumericFamilyFunctions.product(f, g);
        expect(p).toBe(0.03000000163912775);
    });

    it('uint32 values at and above 2^31', () => {
        const stored: number = NumericFamilyFunctions.storeUint32(3000000000);
        expect(stored).toBe(3000000000);
        const minusOne: number = NumericFamilyFunctions.toUint32(-1);
        expect(minusOne).toBe(4294967295);
        const shifted: number = NumericFamilyFunctions.unsignedShift(-1, 28);
        expect(shifted).toBe(15);
        const half: number = NumericFamilyFunctions.unsignedShift(-1294967296, 1);
        expect(half).toBe(1500000000);
    });

    it('bit operations on uint32 operands give the int32 results of JS', () => {
        const u: uint32 = NumericFamilyFunctions.toUint32(-559038737);
        const and: number = NumericFamilyFunctions.and(u, 0xffff0000);
        expect(and).toBe(-559087616);
        const or: number = NumericFamilyFunctions.or(u);
        expect(or).toBe(-559038737);
        const not: number = NumericFamilyFunctions.not(u);
        expect(not).toBe(559038736);
        const xor: number = NumericFamilyFunctions.xor(u, 0xffffffff);
        expect(xor).toBe(559038736);
        const byte: number = NumericFamilyFunctions.byteOf(u, 16);
        expect(byte).toBe(173);
    });

    it('typed-array stores narrow as in JS', () => {
        const s: number = NumericFamilyFunctions.storeInt16(40000);
        expect(s).toBe(-25536);
        const b: number = NumericFamilyFunctions.storeUint8(300);
        expect(b).toBe(44);
        const n: number = NumericFamilyFunctions.storeUint8(-1);
        expect(n).toBe(255);
    });

    it('narrow accessors on byte views see writes through the other view', () => {
        const values = NumericFamilyFunctions.aliasedViews();
        expect(values.length).toBe(7);
        expect(values[0]).toBe(254);
        expect(values[1]).toBe(255);
        expect(values[2]).toBe(4660);
        expect(values[3]).toBe(-25536);
        expect(values[4]).toBe(64);
        expect(values[5]).toBe(156);
        expect(values[6]).toBe(4);
    });
});
