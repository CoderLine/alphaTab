import type { Bow } from '@coderline/alphatab/rendering/bows/Bow';
import { BowDirection } from '@coderline/alphatab/rendering/bows/BowDirection';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

describe('BowDirectionTests', () => {
    /** Directions from the lowest note up for steps listed lowest note first, 'u' or 'd' each. */
    function split(steps: number[], stemUp: boolean): string {
        const index = BowDirection.splitIndex(steps.length, stemUp);
        let result = '';
        for (let i = 0; i < steps.length; i++) {
            result += i >= index ? 'u' : 'd';
        }
        return result;
    }

    it('chord-ties-split-half-and-half', () => {
        expect(split([8, 6, 4, 2], true)).toBe('dduu');
        expect(split([8, 6, 4], true)).toBe('ddu');
        expect(split([8, 6, 4], false)).toBe('duu');
    });

    async function bowsOf(tex: string): Promise<Bow[]> {
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        const score = await VisualTestHelper.loadTex(tex, settings);
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1300;
        renderer.error.on(e => {
            throw e;
        });
        renderer.renderScore(score, [0]);
        const bows: Bow[] = [];
        const groups = renderer.layout!.systems[0].allStaves[0].barRenderers[0].bowGroupsOrNull;
        if (groups) {
            for (const list of groups) {
                for (const b of list) {
                    bows.push(b);
                }
            }
        }
        return bows;
    }

    it('stemless-middle-line-note-ties-up', async () => {
        const bows = await bowsOf('\\staff {score} :1 B4 | B4{t}');
        expect(bows.length).toBe(1);
        expect(bows[0].up).toBe(true);
    });

    it('stemless-chord-ties-as-with-its-computed-stem', async () => {
        // high whole notes get a down stem, so the middle tie of three curves up
        const bows = await bowsOf('\\staff {score} :1 (B4 D5 F5) | (B4{t} D5{t} F5{t})');
        expect(bows.length).toBe(3);
        let up = 0;
        for (const b of bows) {
            up += b.up ? 1 : 0;
        }
        expect(up).toBe(2);
    });
});
