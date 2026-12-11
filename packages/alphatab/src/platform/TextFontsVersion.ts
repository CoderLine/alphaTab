/**
 * The version of the fonts the text engines measure with. It changes when a font is registered with alphaSkia,
 * a font size table measured from a font is stored, the page loads a text font or the web worker registers the
 * fonts of the page. Text measurements and decisions derived from them are valid as long as it stays the same.
 *
 * It is static because the font registries it stands for are global too: alphaSkia and the font size tables
 * per process, `document.fonts` and the fonts of a worker per JavaScript realm. It holds no measurements,
 * renderers only compare it. Increments are rare and not synchronized across threads, a render running on
 * another thread at that moment might still finish with the measurements of the previous version.
 * @internal
 */
export class TextFontsVersion {
    private static _current: number = 0;

    public static get current(): number {
        return TextFontsVersion._current;
    }

    /**
     * Marks all text measurements taken so far as outdated.
     */
    public static increment(): void {
        TextFontsVersion._current++;
    }
}
