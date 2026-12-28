import type { ILogger } from '@coderline/alphasynth/player/Logger';

/**
 * {@link ILogger} that writes to the platform console with an `[AlphaSynth]`
 * prefix. Installed by the web worker host and available to main-thread hosts
 * via `Logger.log = new ConsoleLogger()`.
 *
 * Web-only: uses the `console` global.
 *
 * @internal
 */
export class ConsoleLogger implements ILogger {
    public debug(category: string, msg: string): void {
        console.debug(ConsoleLogger._format(category, msg));
    }

    public info(category: string, msg: string): void {
        console.info(ConsoleLogger._format(category, msg));
    }

    public warning(category: string, msg: string): void {
        console.warn(ConsoleLogger._format(category, msg));
    }

    public error(category: string, msg: string): void {
        console.error(ConsoleLogger._format(category, msg));
    }

    private static _format(category: string, msg: string): string {
        return `[AlphaSynth][${category}] ${msg}`;
    }
}
