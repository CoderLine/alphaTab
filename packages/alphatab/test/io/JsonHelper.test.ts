import { JsonHelper } from '@coderline/alphatab/io/JsonHelper';
import { Clef } from '@coderline/alphatab/model/Clef';
import { Duration } from '@coderline/alphatab/model/Duration';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { Ottavia } from '@coderline/alphatab/model/Ottavia';
import { describe, expect, it } from 'vitest';

describe('JsonHelperTests', () => {
    function dynamicOf(name: string): DynamicValue | null {
        return DynamicValue[name as keyof typeof DynamicValue] ?? null;
    }

    it('finds enum members by name', () => {
        expect(dynamicOf('MF')).toBe(DynamicValue.MF);
        expect(dynamicOf('PPP')).toBe(DynamicValue.PPP);
        expect(dynamicOf('mf')).toBe(null);
        expect(dynamicOf('XX')).toBe(null);
        expect(dynamicOf('')).toBe(null);
        expect(dynamicOf('MF,F')).toBe(null);
    });

    it('reads enum members from texts and numbers', () => {
        expect(JsonHelper.parseEnum<Clef>('G2', Clef)).toBe(Clef.G2);
        expect(JsonHelper.parseEnum<Clef>('g2', Clef)).toBe(Clef.G2);
        expect(JsonHelper.parseEnum<Clef>('4', Clef)).toBe(Clef.G2);
        expect(JsonHelper.parseEnum<Clef>(4, Clef)).toBe(Clef.G2);
        expect(JsonHelper.parseEnum<Clef>(Clef.G2, Clef)).toBe(Clef.G2);
        expect(JsonHelper.parseEnum<Ottavia>('_8VA', Ottavia)).toBe(Ottavia._8va);
        expect(JsonHelper.parseEnum<Duration>('-4', Duration)).toBe(Duration.QuadrupleWhole);
        expect(JsonHelper.parseEnum<Clef>('G2,F4', Clef) ?? null).toBe(null);
        expect(JsonHelper.parseEnum<Clef>('H9', Clef) ?? null).toBe(null);
        expect(JsonHelper.parseEnum<Clef>('', Clef) ?? null).toBe(null);
        expect(JsonHelper.parseEnum<Clef>(null, Clef) ?? null).toBe(null);
        let isRefused = false;
        try {
            JsonHelper.parseEnum<Clef>(true, Clef);
        } catch (_e) {
            isRefused = true;
        }
        expect(isRefused).toBe(true);
    });

    it('reads maps', () => {
        const map = new Map<string, unknown>([
            ['a', 1],
            ['b', 'x']
        ]);
        expect(JsonHelper.getValue(map, 'b') as string).toBe('x');
        expect(JsonHelper.getValue(map, 'c') ?? null).toBe(null);
        expect(JsonHelper.getValue('text', 'length') ?? null).toBe(null);
        const keys: string[] = [];
        JsonHelper.forEach(map, (_v, k) => {
            keys.push(k);
        });
        JsonHelper.forEach('text', (_v, k) => {
            keys.push(k);
        });
        expect(keys.join('')).toBe('ab');
    });
});
