/** @public */
export class SetUser {
    private static readonly _denominators: Set<number> = new Set<number>([1, 2]);
    public names: Set<string> = new Set<string>(['a']);
    public optional: Set<number | null> = new Set<number | null>();

    public sum(numbers: Set<number>, all: Map<string, Set<number>>): number {
        let sum = 0;
        for (const n of numbers) {
            if (SetUser._denominators.has(n)) {
                sum += n;
            }
        }
        for (const n of new Set<number>(all.get('a')!)) {
            sum += n;
        }
        return sum;
    }

    public static isSet(value: () => unknown): boolean {
        return value() instanceof Set;
    }
}
