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

    it('fromJson-surrounding-whitespace', () => {
        expect(Color.fromJson(' #ffffff ')!.rgba).toBe('#FFFFFF');
        expect(Color.fromJson(' rgb(1, 2, 3)\n')!.rgba).toBe('#010203');
    });

    it('fromJson-rgb-numbers', () => {
        expect(Color.fromJson('rgb( 1.9 , 2 ,+3)')!.rgba).toBe('#010203');
        expect(Color.fromJson('rgb(1,2,3,0.5)')!.rgba).toBe(`rgba(1,2,3,${127 / 255})`);
        expect(Color.fromJson('rgba(1,2,3,.5)')!.rgba).toBe(`rgba(1,2,3,${127 / 255})`);
        expect(Color.fromJson('rgb(1,2,3)')!.css).toBe(null);
    });

    it('fromJson-css', () => {
        const values: string[] = [
            'red',
            'var(--ink)',
            'var(--ink, #000)',
            'currentColor',
            'light-dark(#000, #fff)',
            'oklch(0.7 0.2 30)',
            'color-mix(in srgb, currentColor 43%, transparent)',
            'hsl(120, 100%, 50%)',
            'rgb(1 2 3)',
            'rgb(var(--r),2,3)',
            'rgb(100%,0%,0%)',
            'rgba(1,2,3,50%)'
        ];
        for (const value of values) {
            const color = Color.fromJson(value)!;
            expect(color.css).toBe(value);
            expect(color.rgba).toBe(value);
            expect(color.r).toBe(0);
            expect(color.g).toBe(0);
            expect(color.b).toBe(0);
            expect(color.a).toBe(255);
        }
    });

    it('fromJson-css-rejects-markup', () => {
        const values: string[] = [
            'red" onload="alert(1)',
            "red' onload='alert(1)",
            'red><script>',
            'red&quot;',
            'red;stroke:blue',
            'red}*{color:red',
            '\\72 ed',
            'url(#gradient)',
            'var(--x, URL(//example.com/a.svg#a))',
            'rgb(1,2,"3")'
        ];
        for (const value of values) {
            expect(Color.fromJson(value)).toBe(null);
        }
    });

    it('css-toJson-fromJson', () => {
        const json = Color.toJson(Color.fromJson('var(--ink)'));
        expect(json).toBe('var(--ink)');
        expect(Color.fromJson(json)!.css).toBe('var(--ink)');
        expect(Color.toJson(new Color(1, 2, 3))).toBe(new Color(1, 2, 3).raw);
    });

    it('css-ends-with-a-raw-value', () => {
        const color = Color.fromJson('var(--ink)')!;
        color.raw = new Color(1, 2, 3).raw;
        color.updateRgba();
        expect(color.css).toBe(null);
        expect(color.rgba).toBe('#010203');
    });
});
