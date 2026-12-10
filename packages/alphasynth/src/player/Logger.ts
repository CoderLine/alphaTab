import { LogLevel } from '@coderline/alphasynth/player/LogLevel';

/**
 * Sink for the engine's diagnostic output. The transpiled layers do not touch
 * platform consoles; hosts install an implementation (`ConsoleLogger` on the
 * web) in each context they run the player or the worker in.
 *
 * @internal
 */
export interface ILogger {
    /** Receives a {@link LogLevel.Debug} message. */
    debug(category: string, msg: string): void;
    /** Receives a {@link LogLevel.Info} message. */
    info(category: string, msg: string): void;
    /** Receives a {@link LogLevel.Warning} message. */
    warning(category: string, msg: string): void;
    /** Receives a {@link LogLevel.Error} message. */
    error(category: string, msg: string): void;
}

/**
 * Level-filtered logging facade. Messages below {@link logLevel}, and all
 * messages while no {@link log} sink is installed, are dropped. State is
 * per execution context: the main thread and the synthesis worker each hold
 * their own level (`SynthPlayer.logLevel` sets both).
 *
 * @internal
 */
export class Logger {
    /** Messages below this level are dropped. */
    public static logLevel: LogLevel = LogLevel.Info;
    /** Receiver of the messages; `null` discards everything. */
    public static log: ILogger | null = null;

    /** Whether a message at `level` would reach the sink. Guards message construction in busy paths. */
    public static isEnabled(level: LogLevel): boolean {
        return Logger.log !== null && Logger.logLevel !== LogLevel.None && level >= Logger.logLevel;
    }

    public static debug(category: string, msg: string): void {
        if (Logger.isEnabled(LogLevel.Debug)) {
            Logger.log!.debug(category, msg);
        }
    }

    public static info(category: string, msg: string): void {
        if (Logger.isEnabled(LogLevel.Info)) {
            Logger.log!.info(category, msg);
        }
    }

    public static warning(category: string, msg: string): void {
        if (Logger.isEnabled(LogLevel.Warning)) {
            Logger.log!.warning(category, msg);
        }
    }

    public static error(category: string, msg: string): void {
        if (Logger.isEnabled(LogLevel.Error)) {
            Logger.log!.error(category, msg);
        }
    }
}
