import { BeatStyle, BeatSubElement } from '@coderline/alphatab/model/Beat';
import { Color } from '@coderline/alphatab/model/Color';
import { Font } from '@coderline/alphatab/model/Font';
import { LyricsPlacement } from '@coderline/alphatab/model/RenderStylesheet';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import { VisualTestHelper, VisualTestOptions } from 'test/visualTests/VisualTestHelper';
import { describe, it } from 'vitest';

describe('AdditionalLyricsVisualTests', () => {
    function example(name: string, tex: string, tracks: number[], singer: number): VisualTestOptions {
        const options = VisualTestOptions.tex(
            tex,
            `test-data/visual-tests/effects-and-annotations/additional-lyrics-${name}.png`
        );
        options.tracks = tracks;
        options.settings.notation.additionalLyricsTrackIndex = singer;
        return options;
    }

    const parts = `
        \\track "Backing" \\staff {score}
        \\lyrics "My own words"
        :4 C4 D4 E4 r
        \\track "Lead" \\staff {score}
        \\lyrics "One and two and three and four and"
        :8 C5 D5 E5 F5 G5 F5 E5 D5
        \\track "Guitar" \\staff {score tabs}
        :2 0.1 2.1
    `;

    it('own', async () => await VisualTestHelper.runVisualTestFull(example('own', parts, [0], -1)));
    it('both', async () => await VisualTestHelper.runVisualTestFull(example('both', parts, [0, 2], 1)));
    it('additional-only', async () => {
        const o = example('additional-only', parts, [0], 1);
        o.settings.notation.elements.set(NotationElement.EffectLyrics, false);
        await VisualTestHelper.runVisualTestFull(o);
    });
    it('singer-alone', async () => await VisualTestHelper.runVisualTestFull(example('singer-alone', parts, [1], 1)));
    it('singer-visible', async () =>
        await VisualTestHelper.runVisualTestFull(example('singer-visible', parts, [0, 1], 1)));

    it('above-styled', async () => {
        const o = example('above-styled', parts, [0], 1);
        o.score.stylesheet.lyricsPlacement = LyricsPlacement.Above;
        o.settings.display.resources.elementFonts.set(
            NotationElement.EffectAdditionalLyrics,
            new Font('Noto Sans', 20)
        );
        o.settings.display.resources.additionalLyricsColor = new Color(30, 90, 195);
        const beat = o.score.tracks[1].staves[0].bars[0].voices[0].beats[2];
        beat.style = new BeatStyle();
        beat.style.colors.set(BeatSubElement.Effects, new Color(190, 35, 50));
        await VisualTestHelper.runVisualTestFull(o);
    });

    it('tuplets', async () => {
        const o = example(
            'tuplets',
            `
            \\track "Bass" \\staff {score} :4 C3 D3 E3 F3
            \\track "Lead" \\staff {score}
            \\lyrics "Tri-ple time and three and four and"
            :8 C4{tu 3} D4{tu 3} E4{tu 3} :4 F4 :8 G4 F4 E4 D4
        `,
            [0],
            1
        );
        await VisualTestHelper.runVisualTestFull(o);
    });

    it('grace-groups', async () => {
        const o = example(
            'grace-groups',
            `
            \\track "Bass" \\staff {score} :4 C3 D3 E3 F3 | G3 F3 E3 D3
            \\track "Lead" \\staff {score}
            \\lyrics "Mon-day with me love_ me once  fol-low-on and hold_ _"
            :8 D4{gr} C4.4 D4{gr} C4.4 D4{gr} C4.4 D4{gr} C4.4 |
            E4{gr} F4{gr} G4.4 F4.4 E4.4 D4.4
        `,
            [0],
            1
        );
        await VisualTestHelper.runVisualTestFull(o);
    });

    it('verses-and-voices', async () => {
        const o = example(
            'verses-and-voices',
            `
            \\track "Bass" \\staff {score} :2 C3 G3 | C3 G3
            \\track "Choir" \\staff {score}
            \\lyrics "Sing with me to-day and to-night"
            \\lyrics "One two three four five six di~a eight"
            \\lyrics "A-men_ _ so" {voice 1}
            \\voice :4 C5 D5 E5 F5 | G5 A5 B5 C5 |
            \\voice :2 C4 G3 | C4 D4
        `,
            [0],
            1
        );
        await VisualTestHelper.runVisualTestFull(o);
    });

    it('runs-across-bars-and-systems', async () => {
        const o = example(
            'runs',
            `
            \\track "Bass" \\staff {score} :2 C3 G3 | C3 G3 | C3 G3 | C3 G3
            \\track "Lead" \\staff {score}
            \\lyrics "One two three to-day and now to-mor-row we sing_ _ _ _ end"
            \\lyrics "One two three hold_ _ six and hold_ _ ten e-lev-en and the end"
            :4 C5 D5 E5 F5 | G5 A5 B5 C5 | C5 D5 E5 F5 | G5 A5 B5 C5
        `,
            [0],
            1
        );
        o.settings.display.barsPerRow = 2;
        await VisualTestHelper.runVisualTestFull(o);
    });

    const rests = `
        \\track "Resting" \\staff {score} :1 r | r | r | r | r
        \\track "Lead" \\staff {score} \\lyrics "Come back in now" :1 r | r | :4 C4 D4 E4 F4 | r.1 | r.1
        \\track "Bass" \\staff {score} :1 C3 | D3 | E3 | F3 | G3
    `;
    it('resting', async () => await VisualTestHelper.runVisualTestFull(example('resting', rests, [0], 1)));
    it('multi-bar-rest', async () => {
        const o = example('multi-bar-rest', rests, [0], 1);
        o.score.stylesheet.perTrackMultiBarRest = new Set<number>([0]);
        await VisualTestHelper.runVisualTestFull(o);
    });
    it('hidden-staves', async () => {
        const o = example('hidden-staves', rests, [0, 2], 1);
        o.score.stylesheet.hideEmptyStaves = true;
        await VisualTestHelper.runVisualTestFull(o);
    });
});
