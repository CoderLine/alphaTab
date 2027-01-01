/** @public */
export class Sorting {
    public withComparison(numbers: number[], texts: string[], samples: Float32Array, own: OwnSort): void {
        numbers.sort((a, b) => a - b);
        texts.sort((a, b) => a.length - b.length);
        samples.sort((a, b) => a - b);
        own.sort();
    }

    public withoutComparison(numbers: number[], texts: string[], samples: Float32Array): number {
        texts.sort();
        samples.sort();
        return numbers.sort().length;
    }

    public muted(numbers: number[]): void {
        // transpiler-ignore sort-without-comparison: the order by text is wanted
        numbers.sort();
    }
}

/** @public */
export class OwnSort {
    public sort(): void {}
}
