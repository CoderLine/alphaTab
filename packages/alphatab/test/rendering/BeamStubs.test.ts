/** @target web */
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

/** The side of the stem on which the beams that reach no other note are drawn. */
describe('BeamStubs', () => {
    /** The sides of the stubs of the first bar, from left to right. */
    async function stubs(tex: string, staff: string = 'score'): Promise<string> {
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.core.engine = 'svg';
        const score = await VisualTestHelper.loadTex(`\\staff {${staff}} ${tex}`, settings);
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1300;
        renderer.error.on(e => {
            throw e;
        });
        let svg = '';
        renderer.partialLayoutFinished.on(r => renderer.renderResult(r.id));
        renderer.partialRenderFinished.on(r => {
            svg += r.renderResult;
        });
        renderer.renderScore(score, [0]);

        // beams are the only shapes of four straight lines
        const number = '(-?[\\d.]+)';
        const shapes = [...svg.matchAll(new RegExp(`d=" M${number},\\S+ L${number},\\S+ L\\S+ L\\S+ z"`, 'g'))];
        const beams = shapes.map(m => [Number(m[1]), Number(m[2])].sort((a, b) => a - b));
        const isStub = (b: number[]) => b[1] - b[0] < 15;
        const stems = beams.filter(b => !isStub(b)).flat();
        return beams
            .filter(isStub)
            .map(b => (stems.some(x => Math.abs(x - b[0]) < 1.5) ? 'right' : 'left'))
            .join(' ');
    }

    it('second-half-of-a-pair', async () => {
        expect(await stubs('C5.16{d} C5.32 C5.8 r.4 r.2')).toBe('left');
        expect(await stubs('\\ts 3 8 C5.8{d} C5.16 C5.8')).toBe('left');
        expect(await stubs('C5.32 C5.16{d} C5.16{d} C5.32 r.2 r.4')).toBe('right left');
    });

    it('first-half-of-a-pair', async () => {
        expect(await stubs('C5.8 C5.32 C5.16{d} r.4 r.2')).toBe('right');
        expect(await stubs('\\ts 3 8 C5.8 C5.16 C5.8{d}')).toBe('right');
    });

    it('both-in-one-beam', async () => {
        expect(await stubs('\\ts 6 8 C5.8 C5.16 C5.8 C5.16 r.4{d}')).toBe('right left');
    });

    it('tuplet', async () => {
        expect(await stubs('C5.8{d tu 3} C5.16{tu 3} C5.8{tu 3} r.4 r.2')).toBe('left');
    });

    it('tuplet-with-fractional-ticks', async () => {
        const t = 'tu 7 4';
        const pair = `C5.8{d ${t}} C5.16{${t}}`;
        expect(await stubs(`${pair} ${pair} ${pair} C5.8{${t}} r.2`)).toBe('left right left');
        expect(await stubs(`C5.8{${t}} ${pair} C5.8{${t}} C5.8{${t}} C5.8{${t}} C5.8{${t}} r.2`)).toBe('left');
    });

    it('tab', async () => {
        expect(await stubs('3.3.16{d} 3.3.32 3.3.8 r.4 r.2', 'tabs')).toBe('left');
    });

    it('grace-notes-have-no-position', async () => {
        expect(await stubs('C5.4 C5.8{gr} C5.16{gr} C5.8{gr} C5.4 C5.2')).toBe('right');
    });
});
