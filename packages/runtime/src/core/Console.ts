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

    /** The text and the details with spaces between them. */
    private static _print(level: string, text: string, ...details: unknown[]): void {
        const parts: string[] = [text];
        for (const detail of details) {
            parts.push(Items.toText(detail));
        }
        Console._write(level, parts.join(' '));
    }

    public debug(text: string, ...details: unknown[]): void {
        Console._print('Debug', text, ...details);
    }

    public info(text: string, ...details: unknown[]): void {
        Console._print('Info', text, ...details);
    }

    public warn(text: string, ...details: unknown[]): void {
        Console._print('Warn', text, ...details);
    }

    public error(text: string, ...details: unknown[]): void {
        Console._print('Error', text, ...details);
    }

    public log(text: string, ...details: unknown[]): void {
        Console._print('Log', text, ...details);
    }
}
