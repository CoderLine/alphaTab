import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';

/**
 * @partial
 * @internal
 */
export class JsonHelper {
    /**
     * @target web
     * @partial
     */
    public static parseEnum<T>(s: unknown, enumType: any): T | undefined {
        switch (typeof s) {
            case 'string':
                const num = Number.parseInt(s, 10);
                return Number.isNaN(num)
                    ? (enumType[Object.keys(enumType).find(k => k.toLowerCase() === s.toLowerCase()) as any] as any)
                    : (num as unknown as T);
            case 'number':
                return s as unknown as T;
            case 'undefined':
            case 'object':
                return undefined;
        }
        throw new AlphaTabError(AlphaTabErrorType.Format, `Could not parse enum value '${s}'`);
    }

    /**
     * @target web
     * @partial
     */
    public static parseEnumExact<T>(s: string, enumType: any): T | undefined {
        if(s in enumType) {
            return enumType[s] as T;
        }
        return undefined;
    }

    /**
     * Whether the value is a `Map`, also one created in another window or frame.
     * @target web
     */
    public static isMap(v: unknown): v is Map<string, unknown> {
        // every window has its own Map constructor, instanceof only knows the one of this window
        return Object.prototype.toString.call(v) === '[object Map]';
    }

    /**
     * @target web
     * @partial
     */
    public static forEach(s: unknown, func: (v: unknown, k: string) => void): void {
        if (JsonHelper.isMap(s)) {
            s.forEach(func);
        } else if (typeof s === 'object') {
            for (const k in s) {
                func((s as any)[k], k);
            }
        }
        // skip
    }

    /**
     * @target web
     * @partial
     */
    public static getValue(s: unknown, key: string): unknown {
        if (JsonHelper.isMap(s)) {
            return s.get(key);
        }

        if (typeof s === 'object') {
            return (s as any)[key];
        }
        return null;
    }
}
