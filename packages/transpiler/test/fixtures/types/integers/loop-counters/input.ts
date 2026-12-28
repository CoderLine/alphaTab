/**
 * `for` loop counters inferred as `int32` (SYNTAX.md): an `int32` initializer, written only by the
 * incrementor through `++`, `--`, `+=`/`-=` of an `int32` value, and not captured by a closure.
 * @internal
 */
export class InferredCounters {
    private _step: int32 = 2;
    private _ratio: number = 0.5;

    public arrays(values: number[], data: Float32Array, i16: Int16Array, count: number): number {
        let sum = 0;
        for (let i = 0; i < values.length; i++) {
            sum += values[i];
        }
        for (let i = 0; i < data.length; i++) {
            data[i] = values[i] * 2;
            data[i] += 1;
        }
        for (let i = 0; i < count; i++) {
            sum += i16[i];
        }
        return sum;
    }

    public narrow(classes: Uint8Array, dims: Uint8Array, f64: Float64Array, count: int32): number {
        let points = 2;
        for (let i = 0; i < count; i++) {
            points += dims[classes[i]];
            points -= classes[i];
            f64[i] += i;
            f64[i] = i;
            classes[i] = points > 4 ? 0 : points + 1;
        }
        return points;
    }

    public bounds(count: number, data: Float32Array): number {
        let hits = 0;
        for (let i = count - 1; i >= 0; i--) {
            hits += i;
        }
        for (let i = 0, j = 10; i < j; i++, j--) {
            if (i === count) {
                hits++;
            }
        }
        for (let i = 1; i <= data.length; i += this._step) {
            hits += i;
        }
        for (let i = 0; i < count; ++i) {
            for (let k = i + 1; k < count; k += 2) {
                hits -= k;
            }
        }
        return hits;
    }

    public calls(count: number): string {
        let text = '';
        for (let i = 0; i < count; i++) {
            if ((count >>> i) & 1) {
                this._use(i);
            }
            if (i % 2) {
                this._use(i);
            }
            this._log(i);
            this._generic(i);
            console.log(i);
            text += 'item ' + i + ': ' + (i / 2) + ' ' + (i % 3) + ' ' + (i % count) + `${i}`;
        }
        return text;
    }

    public pairs(count: number): number[] {
        for (let i = 0; i < count; i++) {
            if (i > 2) {
                return [i, count];
            }
        }
        return [];
    }

    public negatives(values: number[], count: number, callbacks: (() => number)[]): number {
        let sum = 0;
        // assigned in the body
        for (let i = 0; i < count; i++) {
            if (values[i] < 0) {
                i += 2;
            }
            if (values[i] > 10) {
                i = count;
            }
        }
        // captured by a closure
        for (let i = 0; i < count; i++) {
            callbacks.push(() => i);
        }
        // non-integer step
        for (let i = 0; i < count; i += 0.5) {
            sum += i;
        }
        for (let i = 0; i < count; i += this._ratio) {
            sum += i;
        }
        // `number` initializer
        for (let i = count; i > 0; i--) {
            sum += i;
        }
        for (let i = this._ratio; i < count; i++) {
            sum += i;
        }
        // written type
        for (let i: number = 0; i < count; i++) {
            sum += i;
        }
        // a `number` declared with it
        for (let i = 0, n = count; i < n; i++) {
            sum += i;
        }
        // other updates
        for (let i = 1; i < count; i *= 2) {
            sum += i;
        }
        return sum;
    }

    private _use(value: number): void {}

    private _log(value: unknown): void {}

    private _generic<T>(value: T): T {
        return value;
    }
}
