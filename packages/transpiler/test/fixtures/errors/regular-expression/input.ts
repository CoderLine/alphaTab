/** @internal */
export class RegularExpressions {
    public static supported(text: string): string {
        return text
            .replace(/[^a-zA-Z0-9]/g, '')
            .replace(/[&<>"']/, '')
            .replace(/%([^%]+)%/g, (_match: string, name: string) => name);
    }

    public static whiteSpace(text: string): string {
        return text.replace(/\s+/g, ' ');
    }

    public static optional(text: string): string {
        return text.replace(/ab*/g, '');
    }

    public static anyCase(text: string): string {
        return text.replace(/ab/gi, '');
    }

    public static group(text: string): string {
        return text.replace(/(a)/g, '<$1>');
    }
}
