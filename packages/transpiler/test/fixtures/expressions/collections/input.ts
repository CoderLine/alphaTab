/**
 * @public
 */
export class Collections {
    public makeList(): number[] {
        return [1, 2, 3];
    }

    public get(items: number[], index: number): number {
        return items[index];
    }

    public set(items: number[], index: number, value: number): void {
        items[index] = value;
    }

    public makeMap(): Map<string, number> {
        const m = new Map<string, number>();
        m.set('a', 1);
        m.set('b', 2);
        return m;
    }

    public lookup(m: Map<string, number>, key: string): number {
        return m.get(key) ?? 0;
    }
}

/**
 * `new Array(n)` creates n elements.
 * @public
 */
export class SizedArrays {
    public filled(n: number): number[] {
        return new Array<number>(n).fill(1);
    }

    public literalSize(): number[] {
        return new Array<number>(31).fill(40);
    }
}
