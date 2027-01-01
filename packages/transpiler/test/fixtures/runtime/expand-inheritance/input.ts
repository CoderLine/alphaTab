/**
 * @expand
 * @internal
 */
export class Storage<K, V> {
    protected _key: K;
    protected _value: V;

    public constructor(key: K, value: V) {
        this._key = key;
        this._value = value;
    }

    protected describe(): string {
        return 'storage';
    }
}

/**
 * @expand
 * @internal
 */
export class Entry<K, V> extends Storage<K, V> {
    public with(value: V): Entry<K, V> {
        return new Entry<K, V>(this._key, value);
    }

    public text(): string {
        return this.describe();
    }
}

/** @target kotlin
 * @internal */
export class DoubleObjectStorage<V> extends Storage<number, V> {
    protected override describe(): string {
        return 'numbers';
    }
}

/** @target kotlin
 * @internal */
export class DoubleObjectEntry<V> extends Entry<number, V> {}

/** @internal */
export class EntryUser {
    public names(): Entry<number, string> {
        return new Entry<number, string>(1, 'one').with('eins');
    }

    public texts(): Entry<string, string> {
        return new Entry<string, string>('a', 'b');
    }
}
