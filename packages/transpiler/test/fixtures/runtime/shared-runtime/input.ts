/** @public */
export class SharedRuntimeUser {
    public loops(values: number[], rows: number[][], samples: Float32Array, names: Map<string, number>): number {
        let sum = 0;
        for (const value of values) {
            if (value < 0) {
                continue;
            }
            sum += value;
        }
        for (const row of rows) {
            for (const value of row) {
                sum += value;
            }
        }
        for (const sample of samples) {
            sum += sample;
        }
        for (const [_name, value] of names) {
            sum += value;
        }
        return sum;
    }

    public loopsInUsing(resource: Disposable, values: number[], names: Map<string, number>): number {
        using _resource = resource;
        let sum = 0;
        for (const value of values) {
            using _other = resource;
            sum += value;
        }
        for (const [_, value] of names) {
            sum += value;
        }
        return sum;
    }

    public functionReferences(values: number[]): number {
        const text = values.map((v, i) => SharedRuntimeUser._withIndex(v, i)).join() + values.map(SharedRuntimeUser._text).join();
        return values.filter(SharedRuntimeUser._isFirst).length + text.length;
    }

    private static _withIndex(value: number, index: number): string {
        return `${value}@${index}`;
    }

    private static _isFirst(_value: number, index: number): boolean {
        return index === 0;
    }

    private static _text(value: number): string {
        return `${value}`;
    }

    public rest(...values: number[]): number {
        let sum = 0;
        for (const value of values) {
            sum += value;
        }
        return sum;
    }

    public push(values: number[], more: number[]): number {
        values.push(1);
        values.push(2, 3);
        values.push(...more);
        return values.push(4);
    }

    public indexes(values: number[], samples: Float32Array, index: number, whole: int32): number {
        values[index] = values[index / 2] + values[0] + values[whole];
        samples[index] = samples[index + 1] + samples[index | 0] + samples[whole];
        return samples[index] + samples[Slot.Second];
    }
}

/** @public */
export class SharedRuntimeApi {
    public load(bytes: ArrayBuffer, name: string): string {
        return `${name}: ${bytes.byteLength}`;
    }

    public callbacks(values: number[], samples: Float32Array, names: Set<string>): number {
        const last = values.pop() ?? values.shift() ?? 0;
        values.pop();
        values[0] = last;
        values.forEach((value, i) => values.push(value + i));
        names.forEach(name => values.push(name.length));
        return (
            values.indexOf(1) +
            values.map((value, i) => value * i).length +
            values.filter(value => value > 0).length +
            samples.reduce((sum, value) => sum + value, 0) +
            samples.buffer.byteLength
        );
    }
}

/** @internal */
export enum Slot {
    First = 0,
    Second = 1
}
