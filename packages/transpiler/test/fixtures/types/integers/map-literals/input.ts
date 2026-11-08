/**
 * Maps and tuples written from literals: the tuple elements take the family types written in the
 * map's type arguments or in the tuple slot, and a one-element literal of a nullable `int32` list
 * keeps its element.
 * @internal
 */
export class FamilyMapLiterals {
    public names: Map<int32, string> = new Map<int32, string>([
        [1, 'a'],
        [2, 'b']
    ]);
    public weights: Map<string, uint8> = new Map<string, uint8>([['x', 200]]);
    public pair: [int32, string] = [5, 'five'];
    public optional: Array<int32 | null> = [5];

    public plain(): Map<number, string> {
        return new Map<number, string>([[1, 'a']]);
    }
}
