/**
 * @public
 */
export enum Size {
    Small = 0,
    Large = 1
}

/**
 * Types somebody wrote become `object` / `Any` with the warning `mixed-union`, where they are written.
 * @public
 */
export class Written {
    public field: string | number = 1;
    public list: (string | number)[] = [];

    public result(value: string | number): string | number {
        const local: string | number = value;
        this.list = this.list.map((v): string | number => v);
        return local;
    }
}

/**
 * Types TypeScript infers become the same without a warning.
 * @public
 */
export class Inferred {
    public nested = [
        [1, 'a', Size.Small],
        [2, 'b', Size.Large]
    ];
    public missing = [1, 'a', null];

    public rows(names: string[], size: Size): void {
        const rows = names.map(n => [n, n.length, size, n.length > 1]);
        const first = rows[0];
        this.nested.push([first.length, names[0], size]);
    }

    public written(value: Written): void {
        const result = value.result(1);
        value.list.push(result);
    }
}
