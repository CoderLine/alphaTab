/** @internal */
export class Positions {
    /** @used */
    public static index(index: number): int32 {
        const whole: int32 = Math.trunc(index) as int32;
        return whole === index ? whole : -1;
    }
}
