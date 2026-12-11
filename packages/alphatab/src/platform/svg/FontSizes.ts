import { Environment } from '@coderline/alphatab/Environment';
import { FontStyle, FontWeight } from '@coderline/alphatab/model/Font';
import type { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import { WebPlatform } from '@coderline/alphatab/platform/javascript/WebPlatform';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';

/**
 * Describes the sizes of a font for measuring purposes, measured at {@link FontSizes.measureSize}.
 * @internal
 */
export class FontSizeDefinition {
    /**
     * The widths of each character starting with the ascii code 0x20 at index 0.
     */
    public characterWidths: Uint8Array;

    /**
     * The ink extents above the alphabetic baseline of each character starting with the ascii code 0x20 at index 0.
     */
    public characterAscents: Float32Array;

    /**
     * The ink extents below the alphabetic baseline of each character starting with the ascii code 0x20 at index 0.
     */
    public characterDescents: Float32Array;

    /**
     * The ascent of the font box, used for characters outside {@link characterAscents}.
     */
    public fontAscent: number;

    /**
     * The descent of the font box, used for characters outside {@link characterDescents}.
     */
    public fontDescent: number;

    public constructor(
        characterWidths: Uint8Array,
        characterAscents: Float32Array,
        characterDescents: Float32Array,
        fontAscent: number,
        fontDescent: number
    ) {
        this.characterWidths = characterWidths;
        this.characterAscents = characterAscents;
        this.characterDescents = characterDescents;
        this.fontAscent = fontAscent;
        this.fontDescent = fontDescent;
    }
}

/**
 * This public class stores text widths for several fonts and allows width calculation
 * @internal
 */
export class FontSizes {
    /**
     * The lookup tables by family. Add tables via {@link addLookup}.
     */
    public static readonly fontSizeLookupTables: Map<string, FontSizeDefinition> = new Map<
        string,
        FontSizeDefinition
    >();

    public static readonly ControlChars: number = 0x20;

    /**
     * The font size in pixels the lookup tables are measured with.
     */
    public static readonly measureSize: number = 11;

    /**
     * The definition for environments without text measuring: one fixed width, and the ascent and descent of
     * typical Latin text at {@link measureSize} for every character.
     */
    public static createFallbackDefinition(): FontSizeDefinition {
        return new FontSizeDefinition(new Uint8Array([8]), new Float32Array(0), new Float32Array(0), 8, 2);
    }

    /**
     * Stores the lookup table of the given family: measured on the main thread of browsers, the fallback definition
     * everywhere else.
     */
    public static generateFontLookup(family: string): void {
        if (FontSizes.fontSizeLookupTables.has(family)) {
            return;
        }

        /*@target web*/
        if (FontSizes._generateWebLookup(family)) {
            return;
        }

        FontSizes.addLookup(family, FontSizes.createFallbackDefinition());
    }

    /**
     * Stores the lookup table of the given family unless a table measured from the font is stored already: a family
     * is measured once. Storing a measured table increments the {@link TextFontsVersion}, fallback tables measure all
     * families alike.
     */
    public static addLookup(family: string, data: FontSizeDefinition): void {
        const existing = FontSizes.fontSizeLookupTables.get(family);
        if (existing !== undefined && (!FontSizes._isFallback(existing) || FontSizes._isFallback(data))) {
            return;
        }
        FontSizes.fontSizeLookupTables.set(family, data);
        if (!FontSizes._isFallback(data)) {
            TextFontsVersion.increment();
        }
    }

    /**
     * @target web
     */
    private static _generateWebLookup(family: string): boolean {
        if (!Environment.isRunningInWorker && Environment.webPlatform !== WebPlatform.NodeJs) {
            const canvas: HTMLCanvasElement = document.createElement('canvas');
            const measureContext: CanvasRenderingContext2D = canvas.getContext('2d')!;
            measureContext.font = `${FontSizes.measureSize}px ${family}`;
            measureContext.textBaseline = 'alphabetic';
            const widths: number[] = [];
            const ascents: number[] = [];
            const descents: number[] = [];
            for (let i = FontSizes.ControlChars; i < 255; i++) {
                const s: string = String.fromCharCode(i);
                const metrics = measureContext.measureText(s);
                widths.push(metrics.width);
                ascents.push(metrics.actualBoundingBoxAscent);
                descents.push(metrics.actualBoundingBoxDescent);
            }
            const fontMetrics = measureContext.measureText('H');
            // browsers without font box metrics fall back to the largest characters of the table
            const fontAscent = Number.isFinite(fontMetrics.fontBoundingBoxAscent)
                ? fontMetrics.fontBoundingBoxAscent
                : Math.max(...ascents);
            const fontDescent = Number.isFinite(fontMetrics.fontBoundingBoxDescent)
                ? fontMetrics.fontBoundingBoxDescent
                : Math.max(...descents);

            const data: FontSizeDefinition = new FontSizeDefinition(
                new Uint8Array(widths),
                new Float32Array(ascents),
                new Float32Array(descents),
                fontAscent,
                fontDescent
            );
            FontSizes.addLookup(family, data);
            return true;
        }
        return false;
    }

    /**
     * Whether a table measured from a font, rather than the fallback definition, is stored for one of the families.
     * Does not generate tables.
     */
    public static hasMeasuredTable(families: string[]): boolean {
        return FontSizes._findMeasuredTable(families) !== null;
    }

    private static _findMeasuredTable(families: string[]): FontSizeDefinition | null {
        for (const family of families) {
            const data = FontSizes.fontSizeLookupTables.get(family);
            if (data !== undefined && !FontSizes._isFallback(data)) {
                return data;
            }
        }
        return null;
    }

    private static _isFallback(data: FontSizeDefinition): boolean {
        return data.characterWidths.length === 1;
    }

    /**
     * Measures the given text with the table of the first family which has a measured table. Without one, the table
     * of the first family with any table is used, generating the one of the first family if none exists.
     */
    public static measureString(
        s: string,
        families: string[],
        size: number,
        style: FontStyle,
        weight: FontWeight,
        result: MeasuredText
    ): void {
        let data = FontSizes._findMeasuredTable(families);
        if (data === null) {
            let family = families[0];
            for (const candidate of families) {
                if (FontSizes.fontSizeLookupTables.has(candidate)) {
                    family = candidate;
                    break;
                }
            }
            if (!FontSizes.fontSizeLookupTables.has(family)) {
                FontSizes.generateFontLookup(family);
            }
            data = FontSizes.fontSizeLookupTables.get(family)!;
        }
        FontSizes.measureWithDefinition(data, s, size, style, weight, result);
    }

    /**
     * Measures the given text with the given table.
     */
    public static measureWithDefinition(
        data: FontSizeDefinition,
        s: string,
        size: number,
        style: FontStyle,
        weight: FontWeight,
        result: MeasuredText
    ): void {
        const dataSize: number = FontSizes.measureSize;
        let factor: number = 1;
        if (style === FontStyle.Italic) {
            factor *= 1.1;
        }
        if (weight === FontWeight.Bold) {
            factor *= 1.1;
        }

        let stringSize: number = 0;
        let ascent: number = 0;
        let descent: number = 0;
        for (let i = 0; i < s.length; i++) {
            const code: number = s.charCodeAt(i) - FontSizes.ControlChars;
            if (code >= 0) {
                stringSize += (data.characterWidths[Math.min(data.characterWidths.length - 1, code)] * size) / dataSize;
                if (code < data.characterAscents.length) {
                    ascent = Math.max(ascent, data.characterAscents[code]);
                    descent = Math.max(descent, data.characterDescents[code]);
                } else {
                    ascent = Math.max(ascent, data.fontAscent);
                    descent = Math.max(descent, data.fontDescent);
                }
            }
        }
        ascent = (ascent * size) / dataSize;
        descent = (descent * size) / dataSize;

        // add a small increase of size for spacing/kerning etc.
        // we really need to improve the width calculation, maybe by using offscreencanvas?
        factor *= 1.07;

        result.width = stringSize * factor;
        result.height = ascent + descent;
        result.ascent = ascent;
        result.descent = descent;
    }
}
