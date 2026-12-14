/**
 * One-element literals of `int32`, `int16` and `int8` lists, whose single integer argument would
 * select the size constructor of the Kotlin list, next to a list created with a length.
 * @internal
 */
export class FamilyCollectionLiterals {
    public ints: int32[] = [5];
    public shorts: Array<int16> = [-3];
    public bytes: Array<int8> = [7];
    public unsigned: Array<uint8> = [200];
    public pair: Array<int32> = [1, 2];

    public sized(n: int32): Array<int32> {
        const values: Array<int32> = new Array<int32>(n);
        const single: Array<int32> = [n];
        values.push(single[0]);
        return values;
    }
}
