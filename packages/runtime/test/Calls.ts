import type { Random } from 'test/Random';

/** The items of anything that has some; any other value as it is. */
export function plain(value: any): unknown {
    return typeof value === 'object' && value !== null && Symbol.iterator in value ? [...value] : value;
}

/** The result of a call, or the name of its error. */
export function resultOf(action: () => unknown): unknown {
    try {
        return plain(action());
    } catch (e) {
        return (e as Error).name;
    }
}

const loops = ['keys', 'values', 'entries', Symbol.iterator] as const;
const methods = [
    ...['forEach', 'map', 'flatMap', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'some', 'every'],
    ...['reduce', 'reduceRight', 'sort']
];
/** Our names of the methods called without an initial value. */
const ownNames: Record<string, string> = { reduce: 'reduceFromFirst', reduceRight: 'reduceRightFromLast' };

/**
 * A loop over an array, or a method with a callback, during which `change` is called once with the array. The result
 * is everything the loop or the callback got, and the result of the method.
 */
export function changingCall(random: Random, change: (array: any) => void): (array: any) => unknown {
    const changeAt = random.whole(1, 6);
    const limit = random.pick([-Infinity, Infinity, random.whole(-9, 14)]);
    const [loop, method] = [random.pick([null, null, ...loops]), random.pick(methods)];
    return array => {
        const seen: unknown[] = [];
        let count = 0;
        const step = () => {
            count++;
            if (count === changeAt) {
                change(array);
            }
        };
        const result = resultOf(() => {
            if (loop !== null) {
                for (const item of array[loop]()) {
                    seen.push(item);
                    step();
                }
                return loop;
            }
            if (method === 'sort') {
                // which elements are compared is up to the engine, so only the first time is the same
                return array.sort((a: any, b: any) => {
                    count++;
                    if (count === 1) {
                        change(array);
                    }
                    return (Number(b) || 0) - (Number(a) || 0);
                });
            }
            return array[ownNames[method] in array ? ownNames[method] : method]((...args: any[]) => {
                seen.push([args.pop() === array, ...args]);
                step();
                return method === 'flatMap' ? [args[0]] : args[0] > limit;
            });
        });
        return [method, ...seen, result];
    };
}
