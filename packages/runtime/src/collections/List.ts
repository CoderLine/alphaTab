import { Items } from 'src/collections/Items';
import { NativeArrays } from 'src/core/NativeArrays';
import { Positions } from 'src/core/Positions';

/**
 * The elements of a {@link List} in a native array that grows. Kotlin uses these members. In C# and Python members
 * with the same names are written by hand for their own list class.
 *
 * The transpiler copies the members into every derived class and puts the element type in place of `T`, so
 * {@link DoubleList} holds its elements unboxed. The index signature stands for the index operators of Kotlin, which
 * call {@link getAt} and {@link setAt}. In the browser it does nothing.
 * @target web
 * @target kotlin
 * @expand
 * @public
 */
export abstract class ListStorage<T> {
    [index: number]: T;

    private _items: NativeArray<T> = NativeArrays.create<T>(0);
    private _count: int32 = 0;

    /**
     * @used
     * @internal
     */
    public get count(): int32 {
        return this._count;
    }

    /**
     * What a callback gets for an element that no longer exists, see {@link NativeArrays.missing}.
     * @internal
     */
    protected missing(): T {
        return NativeArrays.missing<T>(this._items);
    }

    /**
     * `list[index]`. An index that does not exist is a `RangeError`.
     * @internal
     * @used
     */
    public getAt(index: int32): T {
        if (index < 0 || index >= this._count) {
            throw this._outside(index);
        }
        return this._items[index];
    }

    /**
     * `list[index] = value`. Behind the end the list grows, a negative index is a `RangeError`.
     * @internal
     * @used
     */
    public setAt(index: int32, value: T): void {
        if (index >= 0 && index < this._count) {
            this._items[index] = value;
        } else {
            this._setOutside(index, value);
        }
    }

    private _setOutside(index: int32, value: T): void {
        if (index < 0) {
            throw this._outside(index);
        }
        this.resize(index + 1);
        this._items[index] = value;
    }

    /**
     * Adds an element at the end.
     * @internal
     */
    public add(value: T): void {
        this._reserveMore(1);
        this._items[this._count] = value;
        this._count++;
    }

    /**
     * Inserts an element before the one at `index`. The caller ensures that `index` is in the list or at its end.
     * @internal
     */
    public insert(index: int32, value: T): void {
        this._reserveMore(1);
        NativeArrays.copy<T>(this._items, index, this._items, index + 1, this._count - index);
        this._items[index] = value;
        this._count++;
    }

    /**
     * Adds `count` elements of `source`, which can be this list. The caller ensures that they exist.
     * @internal
     */
    public addRange(source: ListStorage<T>, start: int32, count: int32): void {
        this._reserveMore(count);
        NativeArrays.copy<T>(source._items, start, this._items, this._count, count);
        this._count += count;
    }

    /**
     * Removes `count` elements. The caller ensures that they exist.
     * @internal
     */
    public removeRange(index: int32, count: int32): void {
        NativeArrays.copy<T>(this._items, index + count, this._items, index, this._count - index - count);
        NativeArrays.fill<T>(this._items, undefined as unknown as T, this._count - count, this._count);
        this._count -= count;
    }

    /**
     * Removes the elements behind `length`, or adds elements with the default value of their type: 0, `false`, `null`.
     * @internal
     */
    public resize(length: int32): void {
        if (length < this._count) {
            this.removeRange(length, this._count - length);
        } else {
            this._reserveMore(length - this._count);
            NativeArrays.fill<T>(this._items, undefined as unknown as T, this._count, length);
            this._count = length;
        }
    }

    /**
     * Makes room for `count` elements in total.
     * @internal
     */
    public reserve(count: int32): void {
        if (this._items.length < count) {
            const larger = NativeArrays.create<T>(count);
            NativeArrays.copy<T>(this._items, 0, larger, 0, this._count);
            this._items = larger;
        }
    }

    /**
     * The first index from `start` on whose element is `===` to `item`, or -1.
     * @internal
     */
    public indexFrom(item: T, start: int32): int32 {
        for (let i: int32 = start; i < this._count; i++) {
            if (Items.isEqual(this._items[i], item)) {
                return i;
            }
        }
        return -1;
    }

    /**
     * A native array with exactly the elements. It can be the one of this list.
     * @target kotlin
     * @internal
     */
    public toNative(): NativeArray<T> {
        if (this._items.length === this._count) {
            return this._items;
        }
        const items = NativeArrays.create<T>(this._count);
        NativeArrays.copy<T>(this._items, 0, items, 0, this._count);
        return items;
    }

    private _reserveMore(count: int32): void {
        if (this._count + count > this._items.length) {
            this.reserve(Math.max(this._count + count, Math.max(4, 2 * this._items.length)));
        }
    }

    /** Built here, because the compiler of Android copies only a small {@link getAt} into its callers. */
    private _outside(index: int32): RangeError {
        return new RangeError(`Index ${Positions.nameOf(index)} is outside of a list of length ${this._count}`);
    }
}

/**
 * `Array` as ECMA-262 (23.1) defines it, with two exceptions: reading an index that does not exist is a
 * `RangeError`, and there are no holes. Elements added by a length have the default value of their type.
 *
 * Methods with a callback visit the elements that existed when the call started and still exist. Members whose name
 * differs from JavaScript name the expression they stand for.
 *
 * In C# these are extension methods on `IList<T>`. In Kotlin some members of 1.x have another type than JavaScript's.
 * There the public member keeps the name, and JavaScript's is internal.
 * @expand
 * @extensionMethods
 * @public
 * @internal csharp
 */
export class List<T> extends ListStorage<T> implements Iterable<T> {
    public constructor() {
        super();
    }

    /**
     * `new Array<T>(length)`
     * @constructs
     */
    public static withLength<T>(length: int32): List<T> {
        const list = new List<T>();
        list.setLength(length);
        return list;
    }

    /**
     * @target kotlin
     * @constructs
     */
    public static withItems<T>(...items: T[]): List<T> {
        const list = new List<T>();
        for (const item of items) {
            list.add(item);
        }
        return list;
    }

    public get length(): number {
        return this.count;
    }

    public [Symbol.iterator](): Iterator<T> {
        return Items.iterate(
            () => this.count,
            (i): T => this.getAt(i)
        );
    }

    /**
     * `list.length = length`
     * @internal
     */
    public setLength(length: number): void {
        const count: int32 = Positions.index(length);
        if (count < 0) {
            throw new RangeError('Invalid array length');
        }
        this.resize(count);
    }

    /** @result web */
    public push(...items: T[]): number {
        for (const item of items) {
            this.add(item);
        }
        return this.count;
    }

    /**
     * @targetName kotlin popOrNull
     * @internal kotlin
     */
    public pop(): T | undefined {
        const last: int32 = this.count - 1;
        if (last < 0) {
            return undefined;
        }
        return this._take(last);
    }

    /**
     * @targetName kotlin shiftOrNull
     * @internal kotlin
     */
    public shift(): T | undefined {
        if (this.count === 0) {
            return undefined;
        }
        return this._take(0);
    }

    private _take(index: int32): T {
        const item: T = this.getAt(index);
        this.removeRange(index, 1);
        return item;
    }

    /** @result web */
    public unshift(...items: T[]): number {
        let i: int32 = 0;
        for (const item of items) {
            this.insert(i, item);
            i++;
        }
        return this.count;
    }

    /** @internal */
    public at(index: number): T | undefined {
        const position: int32 = Positions.at(index, this.count);
        if (position < 0) {
            return undefined;
        }
        return this.getAt(position);
    }

    public slice(start: number = 0, end: number = 2147483647): List<T> {
        const from: int32 = Positions.relative(start, this.count);
        const part = new List<T>();
        part.addRange(this, from, Math.max(0, Positions.relative(end, this.count) - from));
        return part;
    }

    public splice(start: number, deleteCount: number = 2147483647, ...items: T[]): List<T> {
        const from: int32 = Positions.relative(start, this.count);
        const removed = this.slice(from, from + Positions.clamp(deleteCount, this.count - from));
        this.spliceWithoutResult(start, deleteCount, ...items);
        return removed;
    }

    /**
     * {@link splice} for a call whose result is not used.
     * @internal
     */
    public spliceWithoutResult(start: number, deleteCount: number = 2147483647, ...items: T[]): void {
        const from: int32 = Positions.relative(start, this.count);
        this.removeRange(from, Positions.clamp(deleteCount, this.count - from));
        let i: int32 = from;
        for (const item of items) {
            this.insert(i, item);
            i++;
        }
    }

    /**
     * A single value passed to `concat` in JavaScript is a list with this value here.
     * @internal
     */
    public concat(...others: List<T>[]): List<T> {
        const all = this.slice();
        for (const other of others) {
            all.addRange(other, 0, other.count);
        }
        return all;
    }

    public fill(value: T, start: number = 0, end: number = 2147483647): List<T> {
        const to: int32 = Positions.relative(end, this.count);
        for (let i: int32 = Positions.relative(start, this.count); i < to; i++) {
            this.setAt(i, value);
        }
        return this;
    }

    /** @internal */
    public copyWithin(target: number, start: number, end: number = 2147483647): List<T> {
        const part = this.slice(start, end);
        const to: int32 = Positions.relative(target, this.count);
        for (let i: int32 = 0; i < part.count && to + i < this.count; i++) {
            this.setAt(to + i, part.getAt(i));
        }
        return this;
    }

    public reverse(): List<T> {
        let last: int32 = this.count - 1;
        for (let i: int32 = 0; i < last; i++) {
            const item: T = this.getAt(i);
            this.setAt(i, this.getAt(last));
            this.setAt(last, item);
            last--;
        }
        return this;
    }

    /**
     * Kotlin prefers the function `forEach` of its own library over every member with this name.
     * @targetName kotlin forEachItem
     * @internal
     */
    public forEach(action: (item: T, index: number, list: List<T>) => void): void {
        const count: int32 = this.count;
        for (let i: int32 = 0; i < count && i < this.count; i++) {
            action(this.getAt(i), i, this);
        }
    }

    public map<R>(convert: (item: T, index: number, list: List<T>) => R): List<R> {
        const mapped = new List<R>();
        const count: int32 = this.count;
        mapped.reserve(count);
        for (let i: int32 = 0; i < count && i < this.count; i++) {
            mapped.add(convert(this.getAt(i), i, this));
        }
        mapped.resize(count);
        return mapped;
    }

    public flatMap<R>(convert: (item: T, index: number, list: List<T>) => Iterable<R>): List<R> {
        const mapped = new List<R>();
        const count: int32 = this.count;
        for (let i: int32 = 0; i < count && i < this.count; i++) {
            for (const item of convert(this.getAt(i), i, this)) {
                mapped.add(item);
            }
        }
        return mapped;
    }

    public filter(test: (item: T, index: number, list: List<T>) => boolean): List<T> {
        const found = new List<T>();
        const count: int32 = this.count;
        for (let i: int32 = 0; i < count && i < this.count; i++) {
            const item: T = this.getAt(i);
            if (test(item, i, this)) {
                found.add(item);
            }
        }
        return found;
    }

    /** @internal */
    public reduce<R>(combine: (result: R, item: T, index: number, list: List<T>) => R, initial: R): R {
        return this._reduceUp<R>(combine, initial, 0);
    }

    /**
     * `list.reduce(combine)`: the first element is the initial value.
     * @internal
     */
    public reduceFromFirst(combine: (result: T, item: T, index: number, list: List<T>) => T): T {
        this._checkNotEmpty();
        return this._reduceUp<T>(combine, this.getAt(0), 1);
    }

    /** @internal */
    public reduceRight<R>(combine: (result: R, item: T, index: number, list: List<T>) => R, initial: R): R {
        return this._reduceDown<R>(combine, initial, this.count - 1);
    }

    /**
     * `list.reduceRight(combine)`: the last element is the initial value.
     * @internal
     */
    public reduceRightFromLast(combine: (result: T, item: T, index: number, list: List<T>) => T): T {
        this._checkNotEmpty();
        return this._reduceDown<T>(combine, this.getAt(this.count - 1), this.count - 2);
    }

    private _checkNotEmpty(): void {
        if (this.count === 0) {
            throw new TypeError('Reduce of empty array with no initial value');
        }
    }

    private _reduceUp<R>(
        combine: (result: R, item: T, index: number, list: List<T>) => R,
        initial: R,
        start: int32
    ): R {
        let result: R = initial;
        const count: int32 = this.count;
        for (let i: int32 = start; i < count && i < this.count; i++) {
            result = combine(result, this.getAt(i), i, this);
        }
        return result;
    }

    private _reduceDown<R>(
        combine: (result: R, item: T, index: number, list: List<T>) => R,
        initial: R,
        start: int32
    ): R {
        let result: R = initial;
        for (let i: int32 = start; i >= 0; i--) {
            if (i < this.count) {
                result = combine(result, this.getAt(i), i, this);
            }
        }
        return result;
    }

    /** @internal */
    public find(test: (item: T, index: number, list: List<T>) => boolean): T | undefined {
        const count: int32 = this.count;
        for (let i: int32 = 0; i < count; i++) {
            const item: T = this._current(i);
            if (test(item, i, this)) {
                return item;
            }
        }
        return undefined;
    }

    /** @internal */
    public findIndex(test: (item: T, index: number, list: List<T>) => boolean): number {
        const count: int32 = this.count;
        for (let i: int32 = 0; i < count; i++) {
            if (test(this._current(i), i, this)) {
                return i;
            }
        }
        return -1;
    }

    /** @internal */
    public findLast(test: (item: T, index: number, list: List<T>) => boolean): T | undefined {
        for (let i: int32 = this.count - 1; i >= 0; i--) {
            const item: T = this._current(i);
            if (test(item, i, this)) {
                return item;
            }
        }
        return undefined;
    }

    /** @internal */
    public findLastIndex(test: (item: T, index: number, list: List<T>) => boolean): number {
        for (let i: int32 = this.count - 1; i >= 0; i--) {
            if (test(this._current(i), i, this)) {
                return i;
            }
        }
        return -1;
    }

    /** The `find` methods also visit elements their callback has removed. */
    private _current(index: int32): T {
        if (index < this.count) {
            return this.getAt(index);
        }
        return this.missing();
    }

    public some(test: (item: T, index: number, list: List<T>) => boolean): boolean {
        const count: int32 = this.count;
        for (let i: int32 = 0; i < count && i < this.count; i++) {
            if (test(this.getAt(i), i, this)) {
                return true;
            }
        }
        return false;
    }

    public every(test: (item: T, index: number, list: List<T>) => boolean): boolean {
        const count: int32 = this.count;
        for (let i: int32 = 0; i < count && i < this.count; i++) {
            if (!test(this.getAt(i), i, this)) {
                return false;
            }
        }
        return true;
    }

    /** @targetName csharp IndexOfItem */
    public indexOf(item: T, start: number = 0): number {
        return this.indexFrom(item, Positions.relative(start, this.count));
    }

    /** @internal */
    public lastIndexOf(item: T, start: number = 2147483647): number {
        let i: int32 = Positions.last(start, this.count);
        while (i >= 0 && !Items.isEqual(this.getAt(i), item)) {
            i--;
        }
        return i;
    }

    public includes(item: T, start: number = 0): boolean {
        for (let i: int32 = Positions.relative(start, this.count); i < this.count; i++) {
            if (Items.isSame(this.getAt(i), item)) {
                return true;
            }
        }
        return false;
    }

    public join(separator: string = ','): string {
        const parts = NativeArrays.create<string>(this.count);
        for (let i: int32 = 0; i < parts.length; i++) {
            const item: T = this.getAt(i);
            parts[i] = item == null ? '' : Items.toText(item);
        }
        return Items.joinTexts(parts, separator);
    }

    public override toString(): string {
        return this.join();
    }

    /** @internal */
    public values(): Iterator<T> {
        return this[Symbol.iterator]();
    }

    /** @internal */
    public *keys(): Iterator<number> {
        for (let i: int32 = 0; i < this.count; i++) {
            yield i;
        }
    }

    /** @internal */
    public *entries(): Iterator<[number, T]> {
        for (let i: int32 = 0; i < this.count; i++) {
            yield [i, this.getAt(i)];
        }
    }

    /**
     * Without a comparer the elements are sorted by their text, also numbers: 10 comes before 9. The order of equal
     * elements stays. If the comparer throws, the list stays as it was.
     */
    public sort(compare: ((a: T, b: T) => number) | null = null): List<T> {
        const count: int32 = this.count;
        const sorted = Items.hasUndefined() ? this.filter(item => (item as unknown) !== undefined) : this.slice();
        if (compare === null) {
            sorted._mergeSort((a, b) => Lists.compareTexts(Items.toText(a), Items.toText(b)));
        } else {
            sorted._mergeSort(compare);
        }
        sorted.resize(count);
        for (let i: int32 = 0; i < count; i++) {
            this.setAt(i, sorted.getAt(i));
        }
        return this;
    }

    /** Sorts runs of 8 elements by insertion and merges them. */
    private _mergeSort(compare: (a: T, b: T) => number): void {
        const count: int32 = this.count;
        for (let start: int32 = 0; start < count; start += 8) {
            this._insertionSort(start, Math.min(start + 8, count), compare);
        }
        if (count <= 8) {
            return;
        }
        let from: List<T> = this;
        let to: List<T> = this.slice();
        let size: int32 = 8;
        while (size < count) {
            for (let start: int32 = 0; start < count; start += 2 * size) {
                from._merge(to, start, Math.min(start + size, count), Math.min(start + 2 * size, count), compare);
            }
            const other: List<T> = from;
            from = to;
            to = other;
            size *= 2;
        }
        if (from !== this) {
            for (let i: int32 = 0; i < count; i++) {
                this.setAt(i, from.getAt(i));
            }
        }
    }

    private _insertionSort(start: int32, end: int32, compare: (a: T, b: T) => number): void {
        for (let i: int32 = start + 1; i < end; i++) {
            const item: T = this.getAt(i);
            let j: int32 = i;
            while (j > start && compare(this.getAt(j - 1), item) > 0) {
                this.setAt(j, this.getAt(j - 1));
                j--;
            }
            this.setAt(j, item);
        }
    }

    /** Merges the sorted ranges `start` to `middle` and `middle` to `end` into the same place of `to`. */
    private _merge(to: List<T>, start: int32, middle: int32, end: int32, compare: (a: T, b: T) => number): void {
        let left: int32 = start;
        let right: int32 = middle;
        for (let i: int32 = start; i < end; i++) {
            if (left < middle && (right >= end || !(compare(this.getAt(left), this.getAt(right)) > 0))) {
                to.setAt(i, this.getAt(left));
                left++;
            } else {
                to.setAt(i, this.getAt(right));
                right++;
            }
        }
    }

    // The public members of Kotlin's lists that differ from JavaScript.

    /**
     * Adds an element at the end.
     * @target kotlin
     * @targetName kotlin push
     */
    public pushOne(item: T): void {
        this.add(item);
    }

    /**
     * Inserts an element at the start.
     * @target kotlin
     * @targetName kotlin unshift
     */
    public unshiftOne(item: T): void {
        this.insert(0, item);
    }

    /**
     * Removes the last element. An empty list gives `NaN` for floating point numbers and `null` for objects. For all
     * other types it is an error.
     * @target kotlin
     * @targetName kotlin pop
     */
    public popOrMissing(): T {
        const last: int32 = this.count - 1;
        return last < 0 ? this.missing() : this._take(last);
    }

    /**
     * Removes the first element, see {@link popOrMissing} for an empty list.
     * @target kotlin
     * @targetName kotlin shift
     */
    public shiftOrMissing(): T {
        return this.count === 0 ? this.missing() : this._take(0);
    }

    /**
     * Removes all elements from `start` on.
     * @returns the removed elements.
     * @target kotlin
     * @targetName kotlin splice
     */
    public spliceToEnd(start: number): List<T> {
        return this.splice(start, 2147483647);
    }

    /**
     * Replaces elements by those of an iterable.
     * @returns the removed elements.
     * @target kotlin
     * @targetName kotlin splice
     */
    public spliceWith(start: number, deleteCount: number, newElements: Iterable<T>): List<T> {
        const removed = this.splice(start, deleteCount);
        let i: int32 = Positions.relative(start, this.count + removed.count);
        for (const item of newElements) {
            this.insert(i, item);
            i++;
        }
        return removed;
    }

    /**
     * @target kotlin
     * @targetName kotlin splice
     * @hidden
     */
    public spliceOfCompiledApps(start: number, deleteCount: number): void {
        this.spliceWithoutResult(start, deleteCount);
    }

    /**
     * @target kotlin
     * @targetName kotlin splice
     * @hidden
     */
    public spliceItemsOfCompiledApps(start: number, deleteCount: number, ...newElements: T[]): void {
        this.spliceWithoutResult(start, deleteCount, ...newElements);
    }

    /**
     * {@link filter} with a test that narrows the type of the elements.
     * @target kotlin
     * @targetName kotlin filter
     * @internal
     */
    public filterTo<R>(test: (item: T) => boolean): List<R> {
        const found = new List<R>();
        for (let i: int32 = 0; i < this.count; i++) {
            const item: T = this.getAt(i);
            if (test(item)) {
                found.add(item as unknown as R);
            }
        }
        return found;
    }

    /**
     * @target kotlin
     * @targetName kotlin map
     */
    public mapWithIndex<R>(convert: (item: T, index: number) => R): List<R> {
        return this.map((item, index) => convert(item, index));
    }

    /**
     * @target kotlin
     * @targetName kotlin map
     */
    public mapToDouble(convert: (item: T) => number): List<number> {
        const mapped = new List<number>();
        for (let i: int32 = 0; i < this.count; i++) {
            mapped.add(convert(this.getAt(i)));
        }
        return mapped;
    }

    /**
     * @target kotlin
     * @targetName kotlin map mapToInt
     */
    public mapToInt(convert: (item: T) => int32): List<int32> {
        const mapped = new List<int32>();
        for (let i: int32 = 0; i < this.count; i++) {
            mapped.add(convert(this.getAt(i)));
        }
        return mapped;
    }

    /**
     * @target kotlin
     * @targetName kotlin map mapToShort
     */
    public mapToShort(convert: (item: T) => int16): List<int16> {
        const mapped = new List<int16>();
        for (let i: int32 = 0; i < this.count; i++) {
            mapped.add(convert(this.getAt(i)));
        }
        return mapped;
    }

    /**
     * @target kotlin
     * @targetName kotlin map mapToByte
     */
    public mapToByte(convert: (item: T) => int8): List<int8> {
        const mapped = new List<int8>();
        for (let i: int32 = 0; i < this.count; i++) {
            mapped.add(convert(this.getAt(i)));
        }
        return mapped;
    }

    /**
     * @target kotlin
     * @targetName kotlin map mapToUByte
     */
    public mapToUByte(convert: (item: T) => uint8): List<uint8> {
        const mapped = new List<uint8>();
        for (let i: int32 = 0; i < this.count; i++) {
            mapped.add(convert(this.getAt(i)));
        }
        return mapped;
    }

    /**
     * @target kotlin
     * @targetName kotlin map mapToUShort
     */
    public mapToUShort(convert: (item: T) => uint16): List<uint16> {
        const mapped = new List<uint16>();
        for (let i: int32 = 0; i < this.count; i++) {
            mapped.add(convert(this.getAt(i)));
        }
        return mapped;
    }

    /**
     * @target kotlin
     * @targetName kotlin map mapToUInt
     */
    public mapToUInt(convert: (item: T) => uint32): List<uint32> {
        const mapped = new List<uint32>();
        for (let i: int32 = 0; i < this.count; i++) {
            mapped.add(convert(this.getAt(i)));
        }
        return mapped;
    }

    /**
     * @target kotlin
     * @targetName kotlin map mapToFloat
     */
    public mapToFloat(convert: (item: T) => float32): List<float32> {
        const mapped = new List<float32>();
        for (let i: int32 = 0; i < this.count; i++) {
            mapped.add(convert(this.getAt(i)));
        }
        return mapped;
    }

    /**
     * @target kotlin
     * @targetName kotlin map mapToBoolean
     * @internal
     */
    public mapToBoolean(convert: (item: T) => boolean): List<boolean> {
        const mapped = new List<boolean>();
        for (let i: int32 = 0; i < this.count; i++) {
            mapped.add(convert(this.getAt(i)));
        }
        return mapped;
    }
}

/**
 * The static members of `Array`. They are a class of their own because C# has no static members of a generic class
 * without its type arguments.
 * @internal
 */
export class Lists {
    /** `Array.of(...items)` */
    public static of<T>(...items: T[]): List<T> {
        const list = new List<T>();
        list.push(...items);
        return list;
    }

    /**
     * `Array.from(items)`
     * @used
     */
    public static from<T>(items: Iterable<T>): List<T> {
        const list = new List<T>();
        for (const item of items) {
            list.add(item);
        }
        return list;
    }

    /** The order of `<`: texts are compared by their 16-bit units. */
    public static compareTexts(a: string, b: string): number {
        for (let i: int32 = 0; i < a.length && i < b.length; i++) {
            const difference = a.charCodeAt(i) - b.charCodeAt(i);
            if (difference !== 0) {
                return difference;
            }
        }
        return a.length - b.length;
    }
}

// Kotlin boxes the elements of a generic class. These classes take the place of the ones above there.

/** @target kotlin
 * @public */
export class DoubleList extends List<number> {
    /** The elements for a call with any number of arguments: `f(*list.spread())`. */
    public spread(): NativeArray<number> {
        return this.toNative();
    }
}

/** @target kotlin
 * @public */
export class IntList extends List<int32> {
    /** The elements for a call with any number of arguments: `f(*list.spread())`. */
    public spread(): NativeArray<int32> {
        return this.toNative();
    }
}

/** @target kotlin
 * @internal */
export class BooleanList extends List<boolean> {
    /** The elements for a call with any number of arguments: `f(*list.spread())`. */
    public spread(): NativeArray<boolean> {
        return this.toNative();
    }
}

/** @target kotlin
 * @public */
export class ByteList extends List<int8> {
    /** The elements for a call with any number of arguments: `f(*list.spread())`. */
    public spread(): NativeArray<int8> {
        return this.toNative();
    }
}

/** @target kotlin
 * @public */
export class ShortList extends List<int16> {
    /** The elements for a call with any number of arguments: `f(*list.spread())`. */
    public spread(): NativeArray<int16> {
        return this.toNative();
    }
}

/** @target kotlin
 * @public */
export class FloatList extends List<float32> {
    /** The elements for a call with any number of arguments: `f(*list.spread())`. */
    public spread(): NativeArray<float32> {
        return this.toNative();
    }
}

/** @target kotlin
 * @public */
export class UByteList extends List<uint8> {
    /** The elements for a call with any number of arguments: `f(*list.spread())`. */
    public spread(): UnsignedArray<uint8> {
        return NativeArrays.toUnsigned<uint8>(this.toNative());
    }
}

/** @target kotlin
 * @public */
export class UShortList extends List<uint16> {
    /** The elements for a call with any number of arguments: `f(*list.spread())`. */
    public spread(): UnsignedArray<uint16> {
        return NativeArrays.toUnsigned<uint16>(this.toNative());
    }
}

/** @target kotlin
 * @public */
export class UIntList extends List<uint32> {
    /** The elements for a call with any number of arguments: `f(*list.spread())`. */
    public spread(): UnsignedArray<uint32> {
        return NativeArrays.toUnsigned<uint32>(this.toNative());
    }
}
