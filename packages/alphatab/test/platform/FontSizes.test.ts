import { FontStyle, FontWeight } from '@coderline/alphatab/model/Font';
import { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import { FontSizeDefinition, FontSizes } from '@coderline/alphatab/platform/svg/FontSizes';
import { describe, expect, it } from 'vitest';

describe('FontSizesTests', () => {
    const family = 'alphaTab-test-font-sizes';

    /**
     * A table at the measure size where every character is 5 wide, 7 above and 0 below the baseline,
     * except 'g' (3 below) and 'H' (8 above); the font box is 10 above and 4 below.
     */
    function registerTable(): void {
        const count = 255 - FontSizes.ControlChars;
        const widths = new Uint8Array(count);
        const ascents = new Float32Array(count);
        const descents = new Float32Array(count);
        for (let i = 0; i < count; i++) {
            widths[i] = 5;
            ascents[i] = 7;
            descents[i] = 0;
        }
        descents['g'.charCodeAt(0) - FontSizes.ControlChars] = 3;
        ascents['H'.charCodeAt(0) - FontSizes.ControlChars] = 8;
        FontSizes.fontSizeLookupTables.set(family, new FontSizeDefinition(widths, ascents, descents, 10, 4));
    }

    function measure(text: string): MeasuredText {
        const result = new MeasuredText(0, 0);
        FontSizes.measureString(text, [family], FontSizes.measureSize, FontStyle.Plain, FontWeight.Regular, result);
        return result;
    }

    it('ascent-descent-from-characters', () => {
        registerTable();
        try {
            const size = measure('Hag');
            expect(size.ascent).toBeCloseTo(8, 5);
            expect(size.descent).toBeCloseTo(3, 5);
            expect(size.height).toBeCloseTo(11, 5);

            const noDescender = measure('Ha');
            expect(noDescender.descent).toBe(0);
        } finally {
            FontSizes.fontSizeLookupTables.delete(family);
        }
    });

    it('characters-outside-table-use-font-box', () => {
        registerTable();
        try {
            // U+0100 is outside the 0x20-0xFE table
            const size = measure('aĀ');
            expect(size.ascent).toBeCloseTo(10, 5);
            expect(size.descent).toBeCloseTo(4, 5);

            // the last table entry is not used for it
            const lastEntry = measure('aþ');
            expect(lastEntry.ascent).toBeCloseTo(7, 5);
            expect(lastEntry.descent).toBe(0);
        } finally {
            FontSizes.fontSizeLookupTables.delete(family);
        }
    });

    it('scales-with-font-size', () => {
        registerTable();
        try {
            const size = new MeasuredText(0, 0);
            FontSizes.measureString(
                'g',
                [family],
                FontSizes.measureSize * 2,
                FontStyle.Plain,
                FontWeight.Regular,
                size
            );
            expect(size.ascent).toBeCloseTo(14, 5);
            expect(size.descent).toBeCloseTo(6, 5);
        } finally {
            FontSizes.fontSizeLookupTables.delete(family);
        }
    });

    it('prefers-measured-tables-over-fallback', () => {
        const fallbackFamily = 'alphaTab-test-font-sizes-fallback';
        registerTable();
        FontSizes.fontSizeLookupTables.set(fallbackFamily, FontSizes.createFallbackDefinition());
        try {
            expect(FontSizes.hasMeasuredTable([fallbackFamily])).toBe(false);
            expect(FontSizes.hasMeasuredTable([fallbackFamily, family])).toBe(true);

            const size = new MeasuredText(0, 0);
            FontSizes.measureString(
                'g',
                [fallbackFamily, family],
                FontSizes.measureSize,
                FontStyle.Plain,
                FontWeight.Regular,
                size
            );
            expect(size.descent).toBeCloseTo(3, 5);
        } finally {
            FontSizes.fontSizeLookupTables.delete(family);
            FontSizes.fontSizeLookupTables.delete(fallbackFamily);
        }
    });

    it('measured-table-check-does-not-generate', () => {
        const unknownFamily = 'alphaTab-test-font-sizes-unknown';
        expect(FontSizes.hasMeasuredTable([unknownFamily])).toBe(false);
        expect(FontSizes.fontSizeLookupTables.has(unknownFamily)).toBe(false);
    });

    it('measured-text-derives-ascent-descent-from-height', () => {
        const size = new MeasuredText(10, 20);
        expect(size.ascent).toBeCloseTo(16, 5);
        expect(size.descent).toBeCloseTo(4, 5);

        const explicit = new MeasuredText(10, 20, 15, 5);
        expect(explicit.ascent).toBe(15);
        expect(explicit.descent).toBe(5);
    });
});
