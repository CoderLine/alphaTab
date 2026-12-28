/**
 * `>>>` is a logical shift on ToUint32(left) and yields a non-negative number:
 *  - plain use converts the unsigned 32-bit result to a double
 *  - inside another bit operation the result is reinterpreted as a signed int
 *  - the compound form `>>>=` and a non-literal shift count
 *
 * @public
 */
export class UnsignedShift {
    public toUint32(a: number): number {
        return a >>> 0;
    }

    public shift(a: number, n: number): number {
        return a >>> n;
    }

    public nested(a: number, b: number): number {
        return ((a >>> 8) & 0xff) ^ (b >>> 1);
    }

    public chained(a: number): number {
        return (a >>> 4) >>> 4;
    }

    public compound(a: number, n: number): number {
        let x = a;
        x >>>= 3;
        x >>>= n;
        return x;
    }

    public arithmetic(a: number): number {
        return (a >>> 0) + 1;
    }
}
