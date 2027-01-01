import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { Enums } from '@coderline/alphatab/core/Enums';

/**
 * @partial
 * @internal
 */
export class JsonHelper {
    public static parseEnum<T extends number>(s: unknown, enumType: unknown): T | undefined {
        switch (typeof s) {
            case 'string':
                const num = Number.parseInt(s as string, 10);
                return Number.isNaN(num)
                    ? Enums.byName<T>(s as string, enumType, true)
                    : Enums.byNumber<T>(num, enumType);
            case 'number':
                return Enums.byNumber<T>(s as number, enumType);
            case 'undefined':
            case 'object':
                return undefined;
        }
        throw new AlphaTabError(AlphaTabErrorType.Format, `Could not parse enum value '${s}'`);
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
     * The value as a map, or `null` if it is none. In C# and Kotlin also the maps of the platform.
     * @target web
     * @partial
     */
    private static _asMap(v: unknown): Map<string, unknown> | null {
        return JsonHelper.isMap(v) ? v : null;
    }

    public static forEach(s: unknown, func: (v: unknown, k: string) => void): void {
        const map = JsonHelper._asMap(s);
        if (map !== null) {
            for (const [k, v] of map!) {
                func(v, k);
            }
            return;
        }
        /*@target web*/
        if (typeof s === 'object') {
            for (const k in s) {
                func((s as any)[k], k);
            }
        }
    }

    public static getValue(s: unknown, key: string): unknown {
        const map = JsonHelper._asMap(s);
        if (map !== null) {
            return map!.get(key);
        }
        /*@target web*/
        if (typeof s === 'object') {
            return (s as any)[key];
        }
        return null;
    }
}
