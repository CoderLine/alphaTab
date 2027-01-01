/**
 * @public
 */
export class ReplacementPattern {
    public quote(text: string): string {
        return text.replaceAll('a', '<$&>').replaceAll('b', '$ 5').replaceAll(/c/g, '$&');
    }
}
