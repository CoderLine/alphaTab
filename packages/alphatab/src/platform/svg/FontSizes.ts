import { FontStyle, FontWeight } from '@coderline/alphatab/model/Font';
import { Environment } from '@coderline/alphatab/Environment';
import { MeasuredText } from '@coderline/alphatab/platform/ICanvas';
import { WebPlatform } from '@coderline/alphatab/platform/javascript/WebPlatform';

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
 * @partial
 * @internal
 */
export class FontSizes {
    public static readonly fontSizeLookupTables: Map<string, FontSizeDefinition> = new Map<string, FontSizeDefinition>();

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
     * @target web
     * @partial
     */
    public static generateFontLookup(family: string): void {
        if (FontSizes.fontSizeLookupTables.has(family)) {
            return;
        }

        if (!Environment.isRunningInWorker && Environment.webPlatform !== WebPlatform.NodeJs) {
            const canvas: HTMLCanvasElement = document.createElement('canvas');
            const measureContext: CanvasRenderingContext2D = canvas.getContext('2d')!;
            measureContext.font = `${FontSizes.measureSize}px ${family}`;
            measureContext.textBaseline = 'alphabetic';
            const widths: number[] = [];
            const ascents: number[] = [];
            const descents: number[] = [];
            for (let i: number = FontSizes.ControlChars; i < 255; i++) {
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
            FontSizes.fontSizeLookupTables.set(family, data);
        } else {
            FontSizes.fontSizeLookupTables.set(family, FontSizes.createFallbackDefinition());
        }
    }

    public static measureString(
        s: string,
        families: string[],
        size: number,
        style: FontStyle,
        weight: FontWeight
    ): MeasuredText {
        let data: FontSizeDefinition;
        const dataSize: number = FontSizes.measureSize;
        let family = families[0]; // default to first font

        // find a font which is maybe registered already
        for (let i = 0; i < families.length; i++) {
            if (FontSizes.fontSizeLookupTables.has(families[i])) {
                family = families[i];
                break;
            }
        }

        if (!FontSizes.fontSizeLookupTables.has(family)) {
            FontSizes.generateFontLookup(family);
        }
        data = FontSizes.fontSizeLookupTables.get(family)!;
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
        for (let i: number = 0; i < s.length; i++) {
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

        return new MeasuredText(stringSize * factor, ascent + descent, ascent, descent);
    }
}
