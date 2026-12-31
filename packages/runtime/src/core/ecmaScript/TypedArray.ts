import { Items } from 'src/collections/Items';
import { ArrayBuffer } from 'src/core/ecmaScript/ArrayBuffer';
import { Memory } from 'src/core/ecmaScript/Memory';
import { NativeArrays } from 'src/core/NativeArrays';
import { Numbers } from 'src/core/Numbers';
import { Positions } from 'src/core/Positions';

/** @target web */
type Constructor<E extends number, A> = new (
    own: NativeArray<E>,
    owner: A | null,
    buffer: ArrayBuffer | null,
    byteOffset: int32,
    count: int32
) => A;

/**
 * What all typed arrays have in common: `length` elements on the bytes of `buffer`, beginning at `byteOffset`, as
 * ECMA-262 (10.4.5 and 23.2) defines it. One exception: reading an index that does not exist is a `RangeError`.
 *
 * An array created with a length or with values owns its elements in a native array. The first use of its `buffer`
 * moves them into the bytes of an {@link ArrayBuffer}, where they stay. Arrays created on a buffer have them there
 * from the start. No user of the class can tell the difference.
 *
 * The transpiler copies the members into every derived class and puts the element type in place of `E`.
 * The index signature stands for the index operators of C# and Kotlin, which call {@link getAt} and {@link setAt}. In
 * the browser it does nothing.
 * @expand
 * @internal
 */
export abstract class TypedArray<E extends number> implements Iterable<E> {
    [index: number]: number;

    /** The elements of an array that owns them, otherwise empty. */
    private _own: NativeArray<E>;
    /** The array that owns the elements a `subarray` shows. */
    private readonly _owner: TypedArray<E> | null;
    /** @internal */
    protected _buffer: ArrayBuffer | null;
    /**
     * The position of the first element, counted in elements.
     * @internal
     */
    protected readonly _start: int32;
    /** @internal */
    protected readonly _count: int32;

    /**
     * @param own the elements, if the array owns them
     * @param owner the array that owns the elements, if another one does
     * @param buffer the buffer with the elements, if they are in one
     * @param count the number of elements, or -1 for all there are
     * @internal
     */
    public constructor(
        own: NativeArray<E>,
        owner: TypedArray<E> | null,
        buffer: ArrayBuffer | null,
        byteOffset: int32,
        count: int32
    ) {
        const size: int32 = this.elementSize();
        this._buffer = buffer ?? this.asBuffer(own);
        this._own = this._buffer === null ? own : NativeArrays.create<E>(0);
        this._owner = owner;
        this._start = Math.trunc(byteOffset / size) as int32;
        if (count >= 0) {
            this._count = count;
        } else if (buffer === null) {
            this._count = own.length;
        } else {
            this._count = Math.trunc((buffer.intByteLength - byteOffset) / size) as int32;
        }
    }

    /**
     * `new Int16Array(length)`
     * @constructs
     */
    public static withLength<E extends number, A extends TypedArray<E>>(this: Constructor<E, A>, length: number): A {
        return new this(NativeArrays.create<E>(Positions.toLength(length, 2147483647)), null, null, 0, -1);
    }

    /**
     * `new Int16Array(values)`
     * @constructs
     * @internal kotlin
     */
    public static fromValues<E extends number, A extends TypedArray<E>>(
        this: Constructor<E, A>,
        values: Iterable<number>
    ): A {
        const array = new this(NativeArrays.create<E>(TypedArrays.count(values)), null, null, 0, -1);
        array._setAll(values);
        return array;
    }

    /** `Int16Array.from(values)` */
    public static from<E extends number, A extends TypedArray<E>>(
        this: Constructor<E, A>,
        values: Iterable<number>
    ): A {
        const array = new this(NativeArrays.create<E>(TypedArrays.count(values)), null, null, 0, -1);
        array._setAll(values);
        return array;
    }

    /**
     * Uses `elements` without copying them, until the first use of `buffer`.
     * @constructs
     */
    public static wrap<E extends number, A extends TypedArray<E>>(
        this: Constructor<E, A>,
        elements: NativeArray<E>
    ): A {
        return new this(elements, null, null, 0, -1);
    }

    /**
     * `new Int16Array(array)`: a copy. On the platforms `array` has the type of the new one; `fromValues` copies the
     * `toList()` of another type.
     * @constructs
     */
    public static fromTyped<E extends number, A extends TypedArray<E>, S extends TypedArray<number>>(
        this: Constructor<E, A>,
        source: S
    ): A {
        const array = new this(NativeArrays.create<E>(source.intLength), null, null, 0, -1);
        source.checkAttached();
        array.setList(source.toList(), 0);
        return array;
    }

    /**
     * `new Int16Array(buffer, byteOffset)`: up to the end of the buffer.
     * @constructs
     */
    public static onBuffer<E extends number, A extends TypedArray<E>>(
        this: Constructor<E, A>,
        buffer: ArrayBuffer,
        byteOffset: number = 0
    ): A {
        const array = new this(NativeArrays.create<E>(0), null, buffer, Positions.toLength(byteOffset, 2147483647), -1);
        array._checkWindow(buffer, byteOffset, true);
        return array;
    }

    /**
     * `new Int16Array(buffer, byteOffset, length)`
     * @constructs
     */
    public static onBufferWithin<E extends number, A extends TypedArray<E>>(
        this: Constructor<E, A>,
        buffer: ArrayBuffer,
        byteOffset: number,
        length: number
    ): A {
        const array = new this(
            NativeArrays.create<E>(0),
            null,
            buffer,
            Positions.toLength(byteOffset, 2147483647),
            Positions.toLength(length, 2147483647)
        );
        array._checkWindow(buffer, byteOffset, false);
        return array;
    }

    /**
     * A window on bytes, as {@link onBuffer}.
     * @target kotlin
     * @constructs
     */
    public static onBytes<E extends number, A extends TypedArray<E>>(
        this: Constructor<E, A>,
        bytes: UnsignedArray<uint8>
    ): A {
        return new this(NativeArrays.create<E>(0), null, TypedArrays.bufferOf(bytes), 0, -1);
    }

    /**
     * @target kotlin
     * @constructs
     */
    public static onBytesFrom<E extends number, A extends TypedArray<E>>(
        this: Constructor<E, A>,
        bytes: UnsignedArray<uint8>,
        byteOffset: number
    ): A {
        const array = new this(
            NativeArrays.create<E>(0),
            null,
            TypedArrays.bufferOf(bytes),
            Positions.toLength(byteOffset, 2147483647),
            -1
        );
        array._checkWindow(array._buffer!, byteOffset, true);
        return array;
    }

    /**
     * @target kotlin
     * @constructs
     */
    public static onBytesWithin<E extends number, A extends TypedArray<E>>(
        this: Constructor<E, A>,
        bytes: UnsignedArray<uint8>,
        byteOffset: number,
        length: number
    ): A {
        const array = new this(
            NativeArrays.create<E>(0),
            null,
            TypedArrays.bufferOf(bytes),
            Positions.toLength(byteOffset, 2147483647),
            Positions.toLength(length, 2147483647)
        );
        array._checkWindow(array._buffer!, byteOffset, false);
        return array;
    }

    private _setAll(values: Iterable<number>): void {
        let i: int32 = 0;
        for (const value of values) {
            this.setAt(i, this.toElement(value));
            i++;
        }
    }

    private _checkWindow(buffer: ArrayBuffer, byteOffset: number, isToEnd: boolean): void {
        const size: int32 = this.elementSize();
        const offset = Positions.toIndex(byteOffset);
        if (offset % size !== 0) {
            throw new RangeError(`start offset should be a multiple of ${size}`);
        }
        buffer.checkAttached();
        if (isToEnd && buffer.intByteLength % size !== 0) {
            throw new RangeError(`byte length should be a multiple of ${size}`);
        }
        if (this._count < 0 || offset + this._count * (size as number) > buffer.intByteLength) {
            throw new RangeError(`Invalid typed array length: ${this._count}`);
        }
    }

    /** The bytes of one element. */
    protected abstract elementSize(): int32;
    /** The conversion JavaScript makes when a number is stored. */
    protected abstract toElement(value: number): E;
    protected abstract load(bytes: NativeArray<uint8>, index: int32): E;
    protected abstract store(bytes: NativeArray<uint8>, index: int32, value: E): void;
    protected abstract create(
        own: NativeArray<E>,
        owner: TypedArray<E> | null,
        buffer: ArrayBuffer | null,
        byteOffset: int32,
        count: int32
    ): TypedArray<E>;

    /**
     * A buffer on `own` without copying, for the type whose elements are bytes; `null` for the others.
     * @internal
     */
    protected asBuffer(_own: NativeArray<E>): ArrayBuffer | null {
        return null;
    }

    private _new(count: int32): TypedArray<E> {
        return this.create(NativeArrays.create<E>(count), null, null, 0, count);
    }

    /** The buffer the elements are in, if they are in one. */
    private _currentBuffer(): ArrayBuffer | null {
        return this._owner !== null ? this._owner._buffer : this._buffer;
    }

    private _isDetached(): boolean {
        const buffer = this._currentBuffer();
        return buffer !== null && buffer.detached;
    }

    /**
     * Throws a `TypeError` if the buffer was handed over. Every method starts with this check.
     * @internal
     */
    public checkAttached(): void {
        const buffer = this._currentBuffer();
        if (buffer !== null) {
            buffer.checkAttached();
        }
    }

    /**
     * The memory of the elements, the same object for every array on it.
     * @targetName kotlin arrayBuffer
     * @internal kotlin
     */
    public get buffer(): ArrayBuffer {
        return this._owner !== null ? this._owner._share() : this._share();
    }

    /**
     * The elements in a native array. It is the one this array was created with, if this array still has all its
     * elements in it, otherwise a copy.
     * @target kotlin
     */
    public get data(): NativeArray<E> {
        if (this._own.length === this._count) {
            return this._own;
        }
        const elements = NativeArrays.create<E>(this._count);
        for (let i: int32 = 0; i < this._count; i++) {
            elements[i] = this.getAt(i);
        }
        return elements;
    }

    /** Moves the own elements into a buffer, once. */
    private _share(): ArrayBuffer {
        let buffer = this._buffer;
        if (buffer === null) {
            buffer = new ArrayBuffer(Memory.create(this._count * this.elementSize()));
            for (let i: int32 = 0; i < this._count; i++) {
                this.store(buffer.block, i, this._own[i]);
            }
            this._buffer = buffer;
            this._own = NativeArrays.create<E>(0);
        }
        return buffer;
    }

    /** The native array the elements are in, also those of a `subarray`; empty if they are in a buffer. */
    private _elements(): NativeArray<E> {
        return this._owner !== null ? this._owner._own : this._own;
    }

    /**
     * `array[index]`. An index that does not exist is a `RangeError`.
     * @inline
     * @internal
     * @used
     */
    public getAt(index: int32): E {
        const own = this._own;
        return NativeArrays.has<E>(own, index) ? own[index] : this.getElsewhere(index);
    }

    /**
     * `array[index] = value`. An index that does not exist is ignored.
     * @inline
     * @internal
     * @used
     */
    public setAt(index: int32, value: E): void {
        const own = this._own;
        if (NativeArrays.has<E>(own, index)) {
            own[index] = value;
        } else {
            this.setElsewhere(index, value);
        }
    }

    /**
     * {@link getAt} for elements that are not in the native array of this object.
     * @internal
     */
    public getElsewhere(index: int32): E {
        if (index < 0 || index >= this.intLength) {
            throw this.outside(index);
        }
        const buffer = this._buffer;
        return buffer !== null ? this.load(buffer.block, this._start + index) : this._owner!.getAt(this._start + index);
    }

    /**
     * {@link setAt} for elements that are not in the native array of this object.
     * @internal
     */
    public setElsewhere(index: int32, value: E): void {
        if (index < 0 || index >= this.intLength) {
            return;
        }
        const buffer = this._buffer;
        if (buffer !== null) {
            this.store(buffer.block, this._start + index, value);
        } else {
            this._owner!.setAt(this._start + index, value);
        }
    }

    /**
     * The error of an index that does not exist.
     * @internal
     */
    protected outside(index: int32): RangeError {
        return new RangeError(`Index ${Positions.nameOf(index)} is outside of an array of length ${this.intLength}`);
    }

    /** The element for a callback. After a callback has handed the buffer over it is missing. */
    private _current(index: int32): E {
        return this._isDetached() ? NativeArrays.missing<E>(this._own) : this.getAt(index);
    }

    public get length(): number {
        return this.intLength;
    }

    /**
     * @used
     * @internal
     */
    public get intLength(): int32 {
        return this._isDetached() ? 0 : this._count;
    }

    public get byteOffset(): number {
        return this._isDetached() ? 0 : this._start * this.elementSize();
    }

    /** @internal */
    public get byteLength(): number {
        return this.intLength * this.elementSize();
    }

    /** @internal */
    public at(index: number): number | undefined {
        this.checkAttached();
        const position: int32 = Positions.at(index, this._count);
        if (position < 0) {
            return undefined;
        }
        return this.getAt(position);
    }

    /** An array on the same elements. */
    public subarray(begin: number = 0, end: number = 2147483647): TypedArray<E> {
        this.checkAttached();
        const from: int32 = Positions.relative(begin, this._count);
        const count: int32 = Math.max(0, Positions.relative(end, this._count) - from);
        const offset: int32 = (this._start + from) * this.elementSize();
        return this._buffer !== null
            ? this.create(NativeArrays.create<E>(0), null, this._buffer, offset, count)
            : this.create(NativeArrays.create<E>(0), this._owner ?? this, null, offset, count);
    }

    /** A copy of the elements. */
    public slice(begin: number = 0, end: number = 2147483647): TypedArray<E> {
        const part = this.subarray(begin, end);
        const copy = this._new(part._count);
        copy.set(part, 0);
        return copy;
    }

    /** `array.set(source, offset)` with an array of the same type. */
    public set(source: TypedArray<E>, offset: number = 0): void {
        const start: int32 = this._roomFor(source._count, offset);
        source.checkAttached();
        this._copy(source, source._start, start, source._count);
    }

    /**
     * `array.set(source, offset)` with numbers of any other origin.
     * @targetName csharp Set
     * @targetName kotlin set
     */
    public setList(source: number[], offset: number = 0): void {
        const start: int32 = this._roomFor(source.length, offset);
        for (let i: int32 = 0; i < source.length; i++) {
            this.setAt(start + i, this.toElement(source[i]));
        }
    }

    /** The whole `offset`, if `count` elements fit behind it. */
    private _roomFor(count: int32, offset: number): int32 {
        const start = Positions.toIndex(offset);
        this.checkAttached();
        if (start + count > this._count) {
            throw new RangeError('offset is out of bounds');
        }
        return Math.trunc(start) as int32;
    }

    /** Copies `count` elements to `start`. They begin at `from`, counted from the start of the storage of `source`. */
    private _copy(source: TypedArray<E>, from: int32, start: int32, count: int32): void {
        if (count <= 0) {
            return;
        }
        const elements = this._elements();
        const others = source._elements();
        if (elements.length > 0 && others.length > 0) {
            NativeArrays.copy<E>(others, from, elements, this._start + start, count);
        } else if (elements.length === 0 && others.length === 0) {
            const size: int32 = this.elementSize();
            Memory.copy(
                source.buffer.block,
                from * size,
                this.buffer.block,
                (this._start + start) * size,
                count * size
            );
        } else {
            for (let i: int32 = 0; i < count; i++) {
                this.setAt(start + i, source.getAt(i));
            }
        }
    }

    /** @internal */
    public copyWithin(target: number, begin: number = 0, end: number = 2147483647): TypedArray<E> {
        this.checkAttached();
        const to: int32 = Positions.relative(target, this._count);
        const from: int32 = Positions.relative(begin, this._count);
        const count: int32 = Math.min(Positions.relative(end, this._count) - from, this._count - to);
        this._copy(this, this._start + from, to, count);
        return this;
    }

    public fill(value: number, begin: number = 0, end: number = 2147483647): TypedArray<E> {
        this.checkAttached();
        const from: int32 = Positions.relative(begin, this._count);
        const to: int32 = Positions.relative(end, this._count);
        if (from >= to) {
            return this;
        }
        const item: E = this.toElement(value);
        const elements = this._elements();
        if (elements.length > 0) {
            NativeArrays.fill<E>(elements, item, this._start + from, this._start + to);
            return this;
        }
        this.setAt(from, item);
        const size: int32 = this.elementSize();
        const bytes: int32 = (to - from) * size;
        const first: int32 = (this._start + from) * size;
        const block = this.buffer.block;
        // every copy doubles what is filled
        for (let done: int32 = size; done < bytes; done += done) {
            Memory.copy(block, first, block, first + done, Math.min(done, bytes - done));
        }
        return this;
    }

    /**
     * @result web
     * @internal
     */
    public reverse(): TypedArray<E> {
        this._reverse();
        return this;
    }

    /** @internal */
    protected _reverse(): void {
        this.checkAttached();
        let last: int32 = this._count - 1;
        for (let i: int32 = 0; i < last; i++) {
            const item: E = this.getAt(i);
            this.setAt(i, this.getAt(last));
            this.setAt(last, item);
            last--;
        }
    }

    /**
     * Without a comparer the elements are sorted by value, `-0` before 0 and `NaN` at the end.
     * @internal
     */
    public sort(compare: ((a: number, b: number) => number) | null = null): TypedArray<E> {
        this.checkAttached();
        const sorted = this.toList();
        sorted.sort(compare ?? ((a, b) => TypedArrays.compare(a, b)));
        for (let i: int32 = 0; i < sorted.length; i++) {
            this.setAt(i, this.toElement(sorted[i]));
        }
        return this;
    }

    /** @internal */
    public indexOf(value: number, start: number = 0): number {
        this.checkAttached();
        for (let i: int32 = Positions.relative(start, this._count); i < this._count; i++) {
            if (this.getAt(i) === value) {
                return i;
            }
        }
        return -1;
    }

    /** @internal */
    public lastIndexOf(value: number, start: number = 2147483647): number {
        this.checkAttached();
        for (let i: int32 = Positions.last(start, this._count); i >= 0; i--) {
            if (this.getAt(i) === value) {
                return i;
            }
        }
        return -1;
    }

    /** @internal */
    public includes(value: number, start: number = 0): boolean {
        this.checkAttached();
        for (let i: int32 = Positions.relative(start, this._count); i < this._count; i++) {
            const item: number = this.getAt(i);
            if (item === value || (Number.isNaN(item) && Number.isNaN(value))) {
                return true;
            }
        }
        return false;
    }

    /**
     * @targetName kotlin forEachItem
     * @internal
     */
    public forEach(action: (value: number, index: number, array: TypedArray<E>) => void): void {
        this.checkAttached();
        for (let i: int32 = 0; i < this._count; i++) {
            action(this._current(i), i, this);
        }
    }

    /** @internal */
    public map(convert: (value: number, index: number, array: TypedArray<E>) => number): TypedArray<E> {
        this.checkAttached();
        const mapped = this._new(this._count);
        for (let i: int32 = 0; i < this._count; i++) {
            mapped.setAt(i, this.toElement(convert(this._current(i), i, this)));
        }
        return mapped;
    }

    /** @internal */
    public filter(test: (value: number, index: number, array: TypedArray<E>) => boolean): TypedArray<E> {
        this.checkAttached();
        const found: number[] = [];
        for (let i: int32 = 0; i < this._count; i++) {
            const item: E = this._current(i);
            if (test(item, i, this)) {
                found.push(item);
            }
        }
        const kept = this._new(found.length);
        kept.setList(found, 0);
        return kept;
    }

    /** @internal */
    public find(test: (value: number, index: number, array: TypedArray<E>) => boolean): number | undefined {
        this.checkAttached();
        for (let i: int32 = 0; i < this._count; i++) {
            const item: E = this._current(i);
            if (test(item, i, this)) {
                return item;
            }
        }
        return undefined;
    }

    /** @internal */
    public findIndex(test: (value: number, index: number, array: TypedArray<E>) => boolean): number {
        this.checkAttached();
        for (let i: int32 = 0; i < this._count; i++) {
            if (test(this._current(i), i, this)) {
                return i;
            }
        }
        return -1;
    }

    /** @internal */
    public findLast(test: (value: number, index: number, array: TypedArray<E>) => boolean): number | undefined {
        this.checkAttached();
        for (let i: int32 = this._count - 1; i >= 0; i--) {
            const item: E = this._current(i);
            if (test(item, i, this)) {
                return item;
            }
        }
        return undefined;
    }

    /** @internal */
    public findLastIndex(test: (value: number, index: number, array: TypedArray<E>) => boolean): number {
        this.checkAttached();
        for (let i: int32 = this._count - 1; i >= 0; i--) {
            if (test(this._current(i), i, this)) {
                return i;
            }
        }
        return -1;
    }

    public some(test: (value: number, index: number, array: TypedArray<E>) => boolean): boolean {
        return this.findIndex(test) >= 0;
    }

    public every(test: (value: number, index: number, array: TypedArray<E>) => boolean): boolean {
        this.checkAttached();
        for (let i: int32 = 0; i < this._count; i++) {
            if (!test(this._current(i), i, this)) {
                return false;
            }
        }
        return true;
    }

    public reduce(
        combine: (result: number, value: number, index: number, array: TypedArray<E>) => number,
        initial: number
    ): number {
        this.checkAttached();
        return this._reduceUp(combine, initial, 0);
    }

    /**
     * `array.reduce(combine)`: the first element is the initial value.
     * @internal
     */
    public reduceFromFirst(
        combine: (result: number, value: number, index: number, array: TypedArray<E>) => number
    ): number {
        this._checkNotEmpty();
        return this._reduceUp(combine, this.getAt(0), 1);
    }

    /** @internal */
    public reduceRight(
        combine: (result: number, value: number, index: number, array: TypedArray<E>) => number,
        initial: number
    ): number {
        this.checkAttached();
        return this._reduceDown(combine, initial, this._count - 1);
    }

    /**
     * `array.reduceRight(combine)`: the last element is the initial value.
     * @internal
     */
    public reduceRightFromLast(
        combine: (result: number, value: number, index: number, array: TypedArray<E>) => number
    ): number {
        this._checkNotEmpty();
        return this._reduceDown(combine, this.getAt(this._count - 1), this._count - 2);
    }

    private _checkNotEmpty(): void {
        this.checkAttached();
        if (this._count === 0) {
            throw new TypeError('Reduce of empty array with no initial value');
        }
    }

    private _reduceUp(
        combine: (result: number, value: number, index: number, array: TypedArray<E>) => number,
        initial: number,
        start: int32
    ): number {
        let result = initial;
        for (let i: int32 = start; i < this._count; i++) {
            result = combine(result, this._current(i), i, this);
        }
        return result;
    }

    private _reduceDown(
        combine: (result: number, value: number, index: number, array: TypedArray<E>) => number,
        initial: number,
        start: int32
    ): number {
        let result = initial;
        for (let i: int32 = start; i >= 0; i--) {
            result = combine(result, this._current(i), i, this);
        }
        return result;
    }

    /** @internal */
    public values(): Iterable<number> {
        this.checkAttached();
        return this._values();
    }

    private *_values(): Iterable<number> {
        for (let i: int32 = 0; i < this._count; i++) {
            this.checkAttached();
            yield this.getAt(i);
        }
        this.checkAttached();
    }

    public [Symbol.iterator](): Iterator<E> {
        return Items.iterate(
            () => {
                this.checkAttached();
                return this._count;
            },
            (i): E => this.getAt(i)
        );
    }

    /** @internal */
    public keys(): Iterable<number> {
        this.checkAttached();
        return this._keys();
    }

    private *_keys(): Iterable<number> {
        for (let i: int32 = 0; i < this._count; i++) {
            this.checkAttached();
            yield i;
        }
        this.checkAttached();
    }

    /** @internal */
    public entries(): Iterable<[number, number]> {
        this.checkAttached();
        return this._entries();
    }

    private *_entries(): Iterable<[number, number]> {
        for (let i: int32 = 0; i < this._count; i++) {
            this.checkAttached();
            yield [i, this.getAt(i)];
        }
        this.checkAttached();
    }

    /**
     * The elements as a list.
     * @internal
     */
    public toList(): number[] {
        const list: number[] = [];
        for (let i: int32 = 0; i < this._count; i++) {
            list.push(this.getAt(i));
        }
        return list;
    }

    /** @internal */
    public join(separator: string = ','): string {
        this.checkAttached();
        return this.toList().join(separator);
    }

    public toString(): string {
        return this.join();
    }
}

/** @internal */
export class TypedArrays {
    /** @target kotlin */
    public static bufferOf(bytes: UnsignedArray<uint8>): ArrayBuffer {
        return new ArrayBuffer(NativeArrays.ofUnsigned<uint8>(bytes));
    }

    public static count(values: Iterable<number>): int32 {
        let count: int32 = 0;
        for (const _ of values) {
            count++;
        }
        return count;
    }

    /** The order of `sort` without a comparer. */
    public static compare(a: number, b: number): number {
        if (Number.isNaN(a) || Number.isNaN(b)) {
            return (Number.isNaN(a) ? 1 : 0) - (Number.isNaN(b) ? 1 : 0);
        }
        if (a === 0 && b === 0) {
            return 1 / a < 0 ? (1 / b < 0 ? 0 : -1) : 1 / b < 0 ? 1 : 0;
        }
        return a < b ? -1 : a > b ? 1 : 0;
    }
}

/**
 * No source uses this type yet, so it is not transpiled.
 * @target web
 * @internal
 */
export class Int8Array extends TypedArray<int8> {
    public static readonly BYTES_PER_ELEMENT: number = 1;

    /**
     * @inline
     * @internal
     */
    protected override elementSize(): int32 {
        return 1;
    }

    /**
     * @inline
     * @internal
     */
    protected override toElement(value: number): int8 {
        return ((Numbers.toInt32(value) << 24) >> 24) as int8;
    }

    /**
     * @inline
     * @internal
     */
    protected override load(bytes: NativeArray<uint8>, index: int32): int8 {
        return ((Memory.uint8At(bytes, index) << 24) >> 24) as int8;
    }

    /**
     * @inline
     * @internal
     */
    protected override store(bytes: NativeArray<uint8>, index: int32, value: int8): void {
        Memory.setUint8At(bytes, index, (value & 0xff) as uint8);
    }

    /** @internal */
    protected override create(
        own: NativeArray<int8>,
        owner: Int8Array | null,
        buffer: ArrayBuffer | null,
        byteOffset: int32,
        count: int32
    ): Int8Array {
        return new Int8Array(own, owner, buffer, byteOffset, count);
    }
}

/**
 * @partial
 * @public
 */
export class Uint8Array extends TypedArray<uint8> {
    public static readonly BYTES_PER_ELEMENT: number = 1;

    /**
     * `new Uint8Array()`
     * @constructs
     */
    public static empty(): Uint8Array {
        return new Uint8Array(NativeArrays.create<uint8>(0), null, null, 0, -1);
    }

    /**
     * Uses `elements` without copying them. In Kotlin the function `Uint8Array` does this for a `ByteArray`.
     * @target web
     * @target csharp
     * @constructs
     */
    public static override wrap(elements: NativeArray<uint8>): any {
        return new Uint8Array(elements, null, null, 0, -1);
    }

    /**
     * Part of the public API of C#.
     * @result web
     * @internal kotlin
     */
    public override reverse(): Uint8Array {
        this._reverse();
        return this;
    }

    /**
     * The bytes of the array this one is on. Element 0 is at {@link byteOffset}.
     * @target kotlin
     * @targetName kotlin buffer
     */
    public get bytes(): UnsignedArray<uint8> {
        return NativeArrays.toUnsigned<uint8>(this._buffer!.block);
    }

    /**
     * The accessors of 1.10 are inlined in apps and read the bytes themselves.
     * @target kotlin
     * @targetName kotlin getIntByteOffset
     * @hidden
     */
    public intByteOffset(): int32 {
        return this._start;
    }

    /**
     * Kotlin has {@link bytes}.
     * @target web
     * @internal
     */
    public override get data(): NativeArray<uint8> {
        return this._buffer!.block;
    }

    /**
     * @inline
     * @internal
     */
    protected override elementSize(): int32 {
        return 1;
    }

    /**
     * @inline
     * @internal
     */
    protected override toElement(value: number): uint8 {
        return (Numbers.toInt32(value) & 0xff) as uint8;
    }

    /**
     * @inline
     * @internal
     */
    protected override load(bytes: NativeArray<uint8>, index: int32): uint8 {
        return Memory.uint8At(bytes, index);
    }

    /**
     * @inline
     * @internal
     */
    protected override store(bytes: NativeArray<uint8>, index: int32, value: uint8): void {
        Memory.setUint8At(bytes, index, value);
    }

    /**
     * @inline
     * @internal
     */
    public override getAt(index: int32): uint8 {
        const buffer = this._buffer!;
        if (index < 0 || index >= this._count || buffer.detached) {
            throw this.outside(index);
        }
        return Memory.uint8At(buffer.block, this._start + index);
    }

    /**
     * @inline
     * @internal
     */
    public override setAt(index: int32, value: uint8): void {
        const buffer = this._buffer!;
        if (index >= 0 && index < this._count && !buffer.detached) {
            Memory.setUint8At(buffer.block, this._start + index, value);
        }
    }

    /** @internal */
    protected override asBuffer(own: NativeArray<uint8>): ArrayBuffer | null {
        return new ArrayBuffer(Memory.wrap(own));
    }

    /** @internal */
    protected override create(
        own: NativeArray<uint8>,
        owner: Uint8Array | null,
        buffer: ArrayBuffer | null,
        byteOffset: int32,
        count: int32
    ): Uint8Array {
        return new Uint8Array(own, owner, buffer, byteOffset, count);
    }
}

/**
 * No source uses this type yet, so it is not transpiled.
 * @target web
 * @internal
 */
export class Uint8ClampedArray extends TypedArray<uint8> {
    public static readonly BYTES_PER_ELEMENT: number = 1;

    /**
     * @inline
     * @internal
     */
    protected override elementSize(): int32 {
        return 1;
    }

    /**
     * `ToUint8Clamp` (7.1.12): limited to 0 to 255, a half is rounded to the even number.
     * @internal
     */
    protected override toElement(value: number): uint8 {
        if (!(value > 0)) {
            return 0;
        }
        if (value >= 255) {
            return 255;
        }
        const whole: int32 = Math.trunc(value) as int32;
        const rest = value - whole;
        return (rest > 0.5 || (rest === 0.5 && whole % 2 === 1) ? whole + 1 : whole) as uint8;
    }

    /**
     * @inline
     * @internal
     */
    protected override load(bytes: NativeArray<uint8>, index: int32): uint8 {
        return Memory.uint8At(bytes, index);
    }

    /**
     * @inline
     * @internal
     */
    protected override store(bytes: NativeArray<uint8>, index: int32, value: uint8): void {
        Memory.setUint8At(bytes, index, value);
    }

    /** @internal */
    protected override create(
        own: NativeArray<uint8>,
        owner: Uint8ClampedArray | null,
        buffer: ArrayBuffer | null,
        byteOffset: int32,
        count: int32
    ): Uint8ClampedArray {
        return new Uint8ClampedArray(own, owner, buffer, byteOffset, count);
    }
}

/**
 * @partial
 * @public
 */
export class Int16Array extends TypedArray<int16> {
    public static readonly BYTES_PER_ELEMENT: number = 2;

    /**
     * @inline
     * @internal
     */
    protected override elementSize(): int32 {
        return 2;
    }

    /**
     * @inline
     * @internal
     */
    protected override toElement(value: number): int16 {
        return ((Numbers.toInt32(value) << 16) >> 16) as int16;
    }

    /**
     * @inline
     * @internal
     */
    protected override load(bytes: NativeArray<uint8>, index: int32): int16 {
        return Memory.int16At(bytes, index);
    }

    /**
     * @inline
     * @internal
     */
    protected override store(bytes: NativeArray<uint8>, index: int32, value: int16): void {
        Memory.setInt16At(bytes, index, value);
    }

    /** @internal */
    protected override create(
        own: NativeArray<int16>,
        owner: Int16Array | null,
        buffer: ArrayBuffer | null,
        byteOffset: int32,
        count: int32
    ): Int16Array {
        return new Int16Array(own, owner, buffer, byteOffset, count);
    }
}

/**
 * @partial
 * @internal
 */
export class Uint16Array extends TypedArray<uint16> {
    public static readonly BYTES_PER_ELEMENT: number = 2;

    /**
     * @inline
     * @internal
     */
    protected override elementSize(): int32 {
        return 2;
    }

    /**
     * @inline
     * @internal
     */
    protected override toElement(value: number): uint16 {
        return (Numbers.toInt32(value) & 0xffff) as uint16;
    }

    /**
     * @inline
     * @internal
     */
    protected override load(bytes: NativeArray<uint8>, index: int32): uint16 {
        return (Memory.int16At(bytes, index) & 0xffff) as uint16;
    }

    /**
     * @inline
     * @internal
     */
    protected override store(bytes: NativeArray<uint8>, index: int32, value: uint16): void {
        Memory.setInt16At(bytes, index, ((value << 16) >> 16) as int16);
    }

    /** @internal */
    protected override create(
        own: NativeArray<uint16>,
        owner: Uint16Array | null,
        buffer: ArrayBuffer | null,
        byteOffset: int32,
        count: int32
    ): Uint16Array {
        return new Uint16Array(own, owner, buffer, byteOffset, count);
    }
}

/**
 * @partial
 * @open
 * @public
 */
export class Int32Array extends TypedArray<int32> {
    public static readonly BYTES_PER_ELEMENT: number = 4;

    /**
     * @target kotlin
     * @targetName kotlin set
     */
    public setInt(index: int32, value: int32): void {
        this.setAt(index, value);
    }

    /**
     * @target kotlin
     * @targetName kotlin fill
     */
    public fillInt(value: int32): Int32Array {
        return this.fill(value) as Int32Array;
    }

    /** @target kotlin */
    public static invoke(buffer: UnsignedArray<uint8>): Int32Array {
        return Int32Array.onBytes(buffer);
    }

    /**
     * @target kotlin
     * @targetName kotlin invoke
     */
    public static invokeFrom(buffer: UnsignedArray<uint8>, byteOffset: number): Int32Array {
        return Int32Array.onBytesFrom(buffer, byteOffset);
    }

    /**
     * @target kotlin
     * @targetName kotlin invoke
     */
    public static invokeWithin(buffer: UnsignedArray<uint8>, byteOffset: number, length: number): Int32Array {
        return Int32Array.onBytesWithin(buffer, byteOffset, length);
    }

    /**
     * @inline
     * @internal
     */
    protected override elementSize(): int32 {
        return 4;
    }

    /**
     * @inline
     * @internal
     */
    protected override toElement(value: number): int32 {
        return Numbers.toInt32(value);
    }

    /**
     * @inline
     * @internal
     */
    protected override load(bytes: NativeArray<uint8>, index: int32): int32 {
        return Memory.int32At(bytes, index);
    }

    /**
     * @inline
     * @internal
     */
    protected override store(bytes: NativeArray<uint8>, index: int32, value: int32): void {
        Memory.setInt32At(bytes, index, value);
    }

    /** @internal */
    protected override create(
        own: NativeArray<int32>,
        owner: Int32Array | null,
        buffer: ArrayBuffer | null,
        byteOffset: int32,
        count: int32
    ): Int32Array {
        return new Int32Array(own, owner, buffer, byteOffset, count);
    }
}

/**
 * @partial
 * @internal
 */
export class Uint32Array extends TypedArray<uint32> {
    public static readonly BYTES_PER_ELEMENT: number = 4;

    /**
     * @inline
     * @internal
     */
    protected override elementSize(): int32 {
        return 4;
    }

    /**
     * @inline
     * @internal
     */
    protected override toElement(value: number): uint32 {
        return (Numbers.toInt32(value) >>> 0) as uint32;
    }

    /**
     * @inline
     * @internal
     */
    protected override load(bytes: NativeArray<uint8>, index: int32): uint32 {
        return (Memory.int32At(bytes, index) >>> 0) as uint32;
    }

    /**
     * @inline
     * @internal
     */
    protected override store(bytes: NativeArray<uint8>, index: int32, value: uint32): void {
        Memory.setInt32At(bytes, index, (value | 0) as int32);
    }

    /** @internal */
    protected override create(
        own: NativeArray<uint32>,
        owner: Uint32Array | null,
        buffer: ArrayBuffer | null,
        byteOffset: int32,
        count: int32
    ): Uint32Array {
        return new Uint32Array(own, owner, buffer, byteOffset, count);
    }
}

/**
 * @partial
 * @open
 * @public
 */
export class Float32Array extends TypedArray<float32> {
    public static readonly BYTES_PER_ELEMENT: number = 4;

    /** @target kotlin */
    public static invoke(buffer: UnsignedArray<uint8>): Float32Array {
        return Float32Array.onBytes(buffer);
    }

    /**
     * @target kotlin
     * @targetName kotlin invoke
     */
    public static invokeFrom(buffer: UnsignedArray<uint8>, byteOffset: number): Float32Array {
        return Float32Array.onBytesFrom(buffer, byteOffset);
    }

    /**
     * @target kotlin
     * @targetName kotlin invoke
     */
    public static invokeWithin(buffer: UnsignedArray<uint8>, byteOffset: number, length: number): Float32Array {
        return Float32Array.onBytesWithin(buffer, byteOffset, length);
    }

    /**
     * @inline
     * @internal
     */
    protected override elementSize(): int32 {
        return 4;
    }

    /**
     * @inline
     * @internal
     */
    protected override toElement(value: number): float32 {
        return Math.fround(value) as float32;
    }

    /**
     * @inline
     * @internal
     */
    protected override load(bytes: NativeArray<uint8>, index: int32): float32 {
        return Memory.float32At(bytes, index);
    }

    /**
     * @inline
     * @internal
     */
    protected override store(bytes: NativeArray<uint8>, index: int32, value: float32): void {
        Memory.setFloat32At(bytes, index, value);
    }

    /** @internal */
    protected override create(
        own: NativeArray<float32>,
        owner: Float32Array | null,
        buffer: ArrayBuffer | null,
        byteOffset: int32,
        count: int32
    ): Float32Array {
        return new Float32Array(own, owner, buffer, byteOffset, count);
    }
}

/**
 * @partial
 * @open
 * @public
 */
export class Float64Array extends TypedArray<number> {
    public static readonly BYTES_PER_ELEMENT: number = 8;

    /** @target kotlin */
    public static invoke(buffer: UnsignedArray<uint8>): Float64Array {
        return Float64Array.onBytes(buffer);
    }

    /**
     * @target kotlin
     * @targetName kotlin invoke
     */
    public static invokeFrom(buffer: UnsignedArray<uint8>, byteOffset: number): Float64Array {
        return Float64Array.onBytesFrom(buffer, byteOffset);
    }

    /**
     * @target kotlin
     * @targetName kotlin invoke
     */
    public static invokeWithin(buffer: UnsignedArray<uint8>, byteOffset: number, length: number): Float64Array {
        return Float64Array.onBytesWithin(buffer, byteOffset, length);
    }

    /**
     * @inline
     * @internal
     */
    protected override elementSize(): int32 {
        return 8;
    }

    /**
     * @inline
     * @internal
     */
    protected override toElement(value: number): number {
        // the plus only matters in the browser: a missing element is `undefined` there and is stored as `NaN`
        return +value;
    }

    /**
     * @inline
     * @internal
     */
    protected override load(bytes: NativeArray<uint8>, index: int32): number {
        return Memory.float64At(bytes, index);
    }

    /**
     * @inline
     * @internal
     */
    protected override store(bytes: NativeArray<uint8>, index: int32, value: number): void {
        Memory.setFloat64At(bytes, index, value);
    }

    /** @internal */
    protected override create(
        own: NativeArray<number>,
        owner: Float64Array | null,
        buffer: ArrayBuffer | null,
        byteOffset: int32,
        count: int32
    ): Float64Array {
        return new Float64Array(own, owner, buffer, byteOffset, count);
    }
}
