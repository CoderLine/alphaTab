/**
 * An emitter for an event without any value passed to the listeners.
 *
 * Hosts subscribe via {@link IEventEmitter.on} and unsubscribe either via
 * the disposer it returns or via {@link IEventEmitter.off}. The owning class
 * fires the event by casting the field to the concrete {@link EventEmitter}
 * and calling `trigger()` — `trigger` is intentionally not on this interface.
 *
 * @internal
 */
export interface IEventEmitter {
    /**
     * Registers a handler for this event.
     * @param value The function to call when the event occurs.
     * @returns A disposer — call it to unregister the handler. Useful when the
     * original handler reference is not retained (e.g. inline closures in
     * React `useEffect`).
     */
    on(value: () => void): () => void;
    /**
     * Unregisters a previously registered handler.
     * @param value The same reference passed to {@link on} — NOT the disposer it returned.
     */
    off(value: () => void): void;
}

/**
 * An emitter for an event with a single argument passed to the listeners.
 *
 * The argument is typically a named `*EventArgs` class so the event can grow
 * fields without breaking subscribers; primitive `T` (e.g. `number`) is used
 * when the event payload is genuinely a single scalar.
 *
 * @partial
 * @internal
 */
export interface IEventEmitterOfT<T> {
    /**
     * Registers a handler for this event.
     * @param value The function to call when the event occurs.
     * @returns A disposer — call it to unregister the handler. Useful when the
     * original handler reference is not retained (e.g. inline closures in
     * React `useEffect`).
     */
    on(value: (arg: T) => void): () => void;
    /**
     * Unregisters a previously registered handler.
     * @param value The same reference passed to {@link on} — NOT the disposer it returned.
     */
    off(value: (arg: T) => void): void;
}

/**
 * Concrete {@link IEventEmitter} implementation. Owning classes hold the
 * field typed as the interface and cast to this class when firing. Listeners
 * fire synchronously in registration order; one throwing handler aborts the
 * dispatch — hosts are expected to keep handlers throw-free, matching the
 * .NET event convention.
 *
 * The optional `fireOnRegister` callback lets a late subscriber observe a
 * cached "current state" the moment it attaches: when it returns `true`,
 * the new handler is invoked once during `on()`. Used for lifecycle events
 * (e.g. `ready`, `bankLoaded`, `midiLoaded`) where a component that mounts
 * after the engine is already ready would otherwise miss the signal.
 *
 * @internal
 */
export class EventEmitter implements IEventEmitter {
    private _listeners: Array<() => void> = [];
    private readonly _fireOnRegister: (() => boolean) | undefined;

    public constructor(fireOnRegister: (() => boolean) | undefined = undefined) {
        this._fireOnRegister = fireOnRegister;
    }

    public on(value: () => void): () => void {
        this._listeners.push(value);
        if (this._fireOnRegister?.()) {
            value();
        }
        return () => {
            this.off(value);
        };
    }

    public off(value: () => void): void {
        this._listeners = this._listeners.filter(l => l !== value);
    }

    public trigger(): void {
        // by index: a listener can be added meanwhile, here or on another thread
        const listeners = this._listeners;
        for (let i = 0; i < listeners.length; i++) {
            listeners[i]();
        }
    }
}

/**
 * Concrete {@link IEventEmitterOfT} implementation. See {@link EventEmitter}
 * for the listener-firing semantics.
 *
 * The optional `fireOnRegister` callback returns the cached current value or
 * `null` for "no cached value". When non-null, the new handler is invoked
 * once during `on()` with that value. Use only for class-typed `T` (not for
 * primitives), since `T | null` boxes a primitive in the C#/Kotlin transpile.
 *
 * @partial
 * @internal
 */
export class EventEmitterOfT<T> implements IEventEmitterOfT<T> {
    private _listeners: Array<(arg: T) => void> = [];
    private readonly _fireOnRegister: (() => T | null) | undefined;

    public constructor(fireOnRegister: (() => T | null) | undefined = undefined) {
        this._fireOnRegister = fireOnRegister;
    }

    public on(value: (arg: T) => void): () => void {
        this._listeners.push(value);
        if (this._fireOnRegister) {
            const arg = this._fireOnRegister();
            if (arg !== null) {
                value(arg);
            }
        }
        return () => {
            this.off(value);
        };
    }

    public off(value: (arg: T) => void): void {
        this._listeners = this._listeners.filter(l => l !== value);
    }

    public trigger(arg: T): void {
        const listeners = this._listeners;
        for (let i = 0; i < listeners.length; i++) {
            listeners[i](arg);
        }
    }
}
