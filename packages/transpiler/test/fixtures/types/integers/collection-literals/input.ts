/**
 * One-element literals of lists of nullable whole numbers, whose single argument would select the size constructor of
 * the Kotlin list, next to a list created with a length.
 * @internal
 */
export class FamilyCollectionLiterals {
    public ints: Array<int32 | null> = [5];
    public shorts: Array<int16 | null> = [-3];
    public bytes: Array<int8 | null> = [7];
    public pair: Array<int32 | null> = [1, 2];

    public sized(n: int32): Array<int32 | null> {
        const values: Array<int32 | null> = new Array<int32 | null>(n);
        const single: Array<int32 | null> = [n];
        values.push(single[0]);
        return values;
    }
}
