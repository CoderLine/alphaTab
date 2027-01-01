/**
 * The members of an enum by name and by number. The type comes last, as TypeScript passes it.
 * @target web
 * @internal
 */
export class Enums {
    /**
     * @param ignoresCase whether `mf` finds `MF`.
     */
    public static byName<T extends number>(name: string, enumType: any, ignoresCase: boolean = false): T | undefined {
        const lower = name.toLowerCase();
        const key = ignoresCase ? Object.keys(enumType).find(k => k.toLowerCase() === lower) : name;
        return key === undefined ? undefined : enumType[key];
    }

    /**
     * @returns `value` itself, also without a member of this number. Languages whose enums cannot hold it give
     * `undefined`.
     */
    public static byNumber<T extends number>(value: number, _enumType: unknown): T | undefined {
        return value as T;
    }
}
