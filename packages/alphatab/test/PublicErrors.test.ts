/** @target web */
import * as alphaTab from '@coderline/alphatab/alphaTab.core';
import { describe, expect, it } from 'vitest';

describe('PublicErrorsTests', () => {
    it('reader-errors-are-exported', () => {
        let error: unknown = null;
        try {
            alphaTab.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(6));
        } catch (e) {
            error = e;
        }
        expect(error).toBeInstanceOf(alphaTab.io.EndOfReaderError);
        expect(new alphaTab.io.OverflowError('too much')).toBeInstanceOf(alphaTab.AlphaTabError);
    });
});
