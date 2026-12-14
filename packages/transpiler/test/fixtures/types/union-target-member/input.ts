/**
 * The plain-object form of {@link Options}, only available on the web.
 * @target web
 * @public
 */
export interface OptionsJson {
    size?: number;
}

/**
 * @public
 */
export class Options {
    public size: number = 0;
}

/**
 * Union members which are not emitted for the target are dropped, in either order.
 * @public
 */
export class Consumer {
    public readonly options: Options;

    public constructor(options: OptionsJson | Options | null = null) {
        this.options = options instanceof Options ? options : new Options();
    }

    public reversed(options: Options | OptionsJson): number {
        return options instanceof Options ? options.size : 0;
    }
}
