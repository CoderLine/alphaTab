import { Items } from 'src/collections/Items';

/**
 * `console`
 * @partial
 * @internal
 */
export class Console {
    /**
     * @target web
     * @partial
     */
    private static _write(level: string, text: string): void {
        console.log(level, text);
    }

    /** All values with spaces between them. */
    private static _print(level: string, value: unknown, ...details: unknown[]): void {
        const parts: string[] = [Items.toText(value)];
        for (const detail of details) {
            parts.push(Items.toText(detail));
        }
        Console._write(level, parts.join(' '));
    }

    public debug(value: unknown, ...details: unknown[]): void {
        Console._print('Debug', value, ...details);
    }

    public info(value: unknown, ...details: unknown[]): void {
        Console._print('Info', value, ...details);
    }

    public warn(value: unknown, ...details: unknown[]): void {
        Console._print('Warn', value, ...details);
    }

    public error(value: unknown, ...details: unknown[]): void {
        Console._print('Error', value, ...details);
    }

    public log(value: unknown, ...details: unknown[]): void {
        Console._print('Log', value, ...details);
    }
}
