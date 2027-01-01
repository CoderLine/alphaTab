/**
 * The seed of a random run and a checksum of everything it saw. The tests of this folder use the classes of
 * JavaScript, so vitest compares the checksums with the browser's classes, and the transpiled tests with ours.
 * @internal
 */
export class Digest {
    private _seed: number;
    private _sum: number = 0;

    public constructor(seed: number) {
        this._seed = seed;
    }

    public get sum(): number {
        return this._sum;
    }

    /** A whole number from `from` up to `to`, `to` not included. */
    public next(from: number, to: number): number {
        this._seed = (this._seed * 16807) % 2147483647;
        return from + (this._seed % (to - from));
    }

    public see(value: number): void {
        const whole = Number.isNaN(value) || Math.abs(value) > 1e15 ? 7 : Math.trunc(value * 8);
        this._sum = (Math.abs(this._sum * 31 + whole) % 1000003) + (whole < 0 ? 1 : 0);
    }

    public seeText(text: string): void {
        this.see(text.length);
        for (let i = 0; i < text.length; i++) {
            this.see(text.charCodeAt(i));
        }
    }

    /** Whether the platform reports a missing element. In JavaScript it is `undefined`. */
    public static isMissing(read: () => number | undefined): boolean {
        try {
            return read() === undefined;
        } catch (_e) {
            return true;
        }
    }
}
