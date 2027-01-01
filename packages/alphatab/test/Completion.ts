/**
 * A promise that is settled from outside, such as by an event a test waits for.
 * @internal
 */
export class Completion<T> {
    public readonly promise: Promise<T>;
    private _resolve: ((value: T) => void) | null = null;
    private _reject: ((error: Error) => void) | null = null;

    public constructor() {
        this.promise = new Promise<T>((resolve: (value: T) => void, reject: (error: Error) => void) => {
            this._resolve = resolve;
            this._reject = reject;
        });
    }

    public resolve(value: T): void {
        this._resolve!(value);
    }

    public reject(error: Error): void {
        this._reject!(error);
    }
}
