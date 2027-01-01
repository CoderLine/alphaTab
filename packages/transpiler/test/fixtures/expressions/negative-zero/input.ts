/** @public */
export class NegativeZero {
    public round(value: number): number {
        return value < 0 && value > -0.5 ? -0 : value - 0;
    }
}
