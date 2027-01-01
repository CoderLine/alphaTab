import { Map } from 'src/collections/Map';

/**
 * An object with any names as a map.
 * @public
 */
export class Record<TKey, TValue> extends Map<TKey, TValue> {
    public constructor() {
        super();
    }

    /**
     * An object literal.
     * @constructs
     */
    public static fromItems<TKey, TValue>(...items: [TKey, TValue][]): Record<TKey, TValue> {
        const record = new Record<TKey, TValue>();
        for (const [key, value] of items) {
            record.set(key, value);
        }
        return record;
    }
}
