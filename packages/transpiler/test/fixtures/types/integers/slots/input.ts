/**
 * Type mapping of the numeric family (§9.3): fields, parameters, returns and locals of every
 * family type, nullable family types, and integer literals stored into family slots.
 * @internal
 */
export class FamilySlots {
    public i8: int8 = -1;
    public u8: uint8 = 255;
    public i16: int16 = -32768;
    public u16: uint16 = 65535;
    public i32: int32 = 0;
    public alias: int = 1;
    public u32: uint32 = 0xffffffff;
    public f32: float32 = 0;
    public d: number = 0;
    public maybe: int32 | null = null;

    public identity(a: int16, b: uint32): int32 {
        const local: int16 = a;
        const wide: int32 = local;
        const unsigned: uint32 = b;
        this.u32 = unsigned;
        return wide;
    }

    public widenToNumber(a: int32, b: uint8, c: float32): number {
        this.d = a;
        this.d = c;
        const x: number = b;
        return x + this.d;
    }

    public narrowToWider(a: int8, b: uint8): void {
        const s: int16 = a;
        const t: uint16 = b;
        const u: uint32 = t;
        const f: float32 = s;
        this.i32 = FamilySlots.length(t, f) + s;
    }

    public nullable(value: int32 | null): int32 {
        if (value !== null) {
            return value;
        }
        return this.maybe ?? 0;
    }

    private static length(a: uint16, _f: float32): int32 {
        return a;
    }
}
