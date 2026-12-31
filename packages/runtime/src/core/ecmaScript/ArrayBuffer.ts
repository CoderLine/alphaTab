import { Memory } from 'src/core/ecmaScript/Memory';
import { Positions } from 'src/core/Positions';

/**
 * A block of raw bytes, as ECMA-262 (25.1) defines it. Typed arrays and {@link DataView} are windows on it.
 * @partial
 * @public
 */
export class ArrayBuffer {
    /**
     * The bytes. Replaced by an empty block when they are handed over.
     * @internal
     */
    public block: NativeArray<uint8>;
    private _isDetached: boolean = false;

    /**
     * A buffer on `block` without copying it.
     * @internal kotlin
     */
    public constructor(block: NativeArray<uint8>) {
        this.block = block;
    }

    /**
     * `new ArrayBuffer(byteLength)`
     * @constructs
     */
    public static withLength(byteLength: number): ArrayBuffer {
        return new ArrayBuffer(Memory.create(Positions.toLength(byteLength, 2147483647)));
    }

    /** @internal */
    public get intByteLength(): int32 {
        return this.block.length;
    }

    public get byteLength(): number {
        return this.intByteLength;
    }

    /**
     * Whether the bytes were handed over to another buffer.
     * @internal
     */
    public get detached(): boolean {
        return this._isDetached;
    }

    /** A copy of the bytes from `begin` up to `end`, `end` not included. Negative positions count from the end. */
    public slice(begin: number = 0, end: number = 2147483647): ArrayBuffer {
        this.checkAttached();
        const from: int32 = Positions.relative(begin, this.intByteLength);
        const count: int32 = Math.max(0, Positions.relative(end, this.intByteLength) - from);
        const copy = new ArrayBuffer(Memory.create(count));
        Memory.copy(this.block, from, copy.block, 0, count);
        return copy;
    }

    /**
     * Hands the bytes over to a new buffer. This one is empty afterwards, and so are all windows on it.
     * @param newLength the length of the new buffer, if it differs
     * @internal
     */
    public transfer(newLength: number | undefined = undefined): ArrayBuffer {
        const length: int32 = newLength === undefined ? this.intByteLength : Positions.toLength(newLength, 2147483647);
        this.checkAttached();
        let block = this.block;
        if (length !== this.intByteLength) {
            block = Memory.create(length);
            Memory.copy(this.block, 0, block, 0, Math.min(length, this.intByteLength));
        }
        this.block = Memory.create(0);
        this._isDetached = true;
        return new ArrayBuffer(block);
    }

    /**
     * Throws a `TypeError` if the bytes were handed over.
     * @internal
     */
    public checkAttached(): void {
        if (this._isDetached) {
            throw new TypeError('Cannot perform the operation on a detached ArrayBuffer');
        }
    }
}
