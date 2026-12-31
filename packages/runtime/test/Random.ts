/**
 * Random numbers for comparing our classes with those of the browser. The seed makes every run the same.
 * @internal
 */
export class Random {
    public constructor(private _seed: number) {}

    /** A number from 0 up to 1. */
    public next(): number {
        this._seed = (Math.imul(this._seed, 1103515245) + 12345) >>> 0;
        return this._seed / 4294967296;
    }

    /** A whole number from `from` up to `to`, `to` not included. */
    public whole(from: number, to: number): number {
        return from + Math.floor(this.next() * (to - from));
    }

    /** A position as {@link whole}, sometimes with a fraction or no position at all. */
    public position(from: number, to: number): number {
        const whole = this.whole(from, to);
        return this.pick([whole, whole, whole, whole, whole + 0.5, this.pick([NaN, -0, -0.5, -Infinity, Infinity])]);
    }

    public pick<T>(items: readonly T[]): T {
        return items[this.whole(0, items.length)];
    }

    /** A number of any kind: small, large, broken, or one of the special values. */
    public value(): number {
        const special = this.pick([NaN, -0, 0, Infinity, -Infinity, null, null, null, null, null]);
        return special ?? (this.next() < 0.5 ? this.whole(-9, 9) : (this.next() - 0.5) * 2 ** this.whole(1, 40));
    }
}
