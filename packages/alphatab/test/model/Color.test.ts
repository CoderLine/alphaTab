import { describe, expect, it } from 'vitest';
import { Color } from '@coderline/alphatab/model/Color';
describe('ColorTests', () => {
    it('fromJson-number', () => {
        const color = Color.fromJson(-635386);

        expect(color!.rgba).toBe('#F64E06');
    });

    it('fromJson-#RGB', () => {
        const color = Color.fromJson('#0f0');

        expect(color!.rgba).toBe('#00FF00');
    });

    it('fromJson-#RGBA', () => {
        const color = Color.fromJson('#0f09');

        expect(color!.rgba).toBe('rgba(0,255,0,0.6)');
    });

    it('fromJson-#RRGGBB', () => {
        const color = Color.fromJson('#f64e06');

        expect(color!.rgba).toBe('#F64E06');
    });

    it('fromJson-#RRGGBBAA', () => {
        const color = Color.fromJson('#f64e0600');

        expect(color!.rgba).toBe('rgba(246,78,6,0)');
    });

    it('fromJson-rgb', () => {
        const color = Color.fromJson('rgb(246,78,6)');

        expect(color!.rgba).toBe('#F64E06');
    });

    it('fromJson-rgba', () => {
        const color = Color.fromJson('rgba(246,78,6,0)');

        expect(color!.rgba).toBe('rgba(246,78,6,0)');
    });

    it('fromJson-null', () => {
        expect(Color.fromJson(null)).toBe(null);
    });

    it('toJson-fromJson-null', () => {
        expect(Color.fromJson(Color.toJson(null))).toBe(null);
    });

    it('fromJson-malformed-hex', () => {
        const values: string[] = ['#', '#12', '#12345', '#ggg', '#gg0000', '#0000001g', '#+1+2+3'];
        for (const value of values) {
            expect(Color.fromJson(value)).toBe(null);
        }
    });

    it('fromJson-empty', () => {
        expect(Color.fromJson('')).toBe(null);
        expect(Color.fromJson(' ')).toBe(null);
    });
});
