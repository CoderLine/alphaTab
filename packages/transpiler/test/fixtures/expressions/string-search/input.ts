/**
 * Searching in texts compares characters, whatever the culture of the platform.
 *
 * @public
 */
export class StringSearch {
    public first(text: string, from: number): number {
        return text.indexOf('/') + text.indexOf('/', from);
    }

    public last(text: string): number {
        return text.lastIndexOf('/');
    }

    public isMatch(text: string | undefined): boolean {
        return text!.startsWith('<') && text!.endsWith('>') && text!.includes('/');
    }

    public list(items: string[]): number {
        return items.indexOf('/') + items.lastIndexOf('/');
    }
}
