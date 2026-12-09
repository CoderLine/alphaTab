/**
 * @public
 */
export class AsyncTag {
    /**
     * @async
     */
    public load(): Promise<number> {
        return Promise.resolve(42);
    }
}

/**
 * @public
 */
export interface AsyncTagSource {
    /**
     * @async
     */
    load(): Promise<number>;
}

/**
 * @public
 */
export class AsyncTagCaller {
    public async fromClass(tag: AsyncTag): Promise<number> {
        return (await tag.load()) + 1;
    }

    public async fromInterface(source: AsyncTagSource): Promise<number> {
        return (await source.load()) + 1;
    }

    public pending(tag: AsyncTag): Promise<number> {
        return tag.load();
    }
}
