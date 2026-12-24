import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { Score } from '@coderline/alphatab/model/Score';
import { CssFontSvgCanvas } from '@coderline/alphatab/platform/svg/CssFontSvgCanvas';
import { type BarRendererBase, NoteXPosition, NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { BeatXPosition } from '@coderline/alphatab/rendering/BeatXPosition';
import type { EffectBand, EffectBandXRange } from '@coderline/alphatab/rendering/EffectBand';
import type { EffectGlyph } from '@coderline/alphatab/rendering/glyphs/EffectGlyph';
import type { LyricsGlyph } from '@coderline/alphatab/rendering/glyphs/LyricsGlyph';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import type { RenderStaff } from '@coderline/alphatab/rendering/staves/RenderStaff';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

/**
 * Vertical placement of effect bands against the content of the staff.
 */
describe('EffectPlacementTests', () => {
    async function render(
        tex: string,
        configure?: (settings: Settings, score: Score) => void,
        tracks?: number[]
    ): Promise<ScoreRenderer> {
        const settings = new Settings();
        // skia engine and fonts of the visual references: text sizes take part in the placement
        VisualTestHelper.prepareSettingsForTest(settings);
        const score = await VisualTestHelper.loadTex(tex, settings, configure);
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1300;
        renderer.error.on(e => {
            throw e;
        });
        renderer.renderScore(score, tracks ?? [0]);
        return renderer;
    }

    function firstStaff(renderer: ScoreRenderer): RenderStaff {
        return renderer.layout!.systems[0].allStaves[0];
    }

    function band(r: BarRendererBase, effectId: string, top: boolean): EffectBand | null {
        for (const b of top ? r.topEffects.bands : r.bottomEffects.bands) {
            if (!b.isEmpty && b.info.effectId === effectId) {
                return b;
            }
        }
        return null;
    }

    it('directions-target-occupies-bar-start', async () => {
        // the segno paints at the bar start, the beat text near the bar end: neither stacks above the other
        const renderer = await render(':4 C4 C4 C4 C4 | \\jump Segno C4 C4 C4{txt "words"} C4');
        const r = firstStaff(renderer).barRenderers[1];
        const directions = band(r, 'EffectDirections', true)!;
        const text = band(r, 'EffectText', true)!;
        const range: EffectBandXRange = { xStart: 0, xEnd: 0 };
        expect(directions.computeLocalXRange(range)).toBe(true);
        expect(range.xStart).toBe(0);
        expect(range.xEnd).toBeLessThan(r.width / 4);
        expect(directions.placedMagnitude).toBeLessThan(text.placedMagnitude + text.height);
    });

    it('directions-jump-occupies-bar-end', async () => {
        const renderer = await render(':4 C4 C4 C4 C4 | \\jump DaCapo C4{txt "words"} C4 C4 C4');
        const r = firstStaff(renderer).barRenderers[1];
        const directions = band(r, 'EffectDirections', true)!;
        const text = band(r, 'EffectText', true)!;
        const range: EffectBandXRange = { xStart: 0, xEnd: 0 };
        expect(directions.computeLocalXRange(range)).toBe(true);
        expect(range.xStart).toBeGreaterThan((r.width * 3) / 4);
        expect(range.xEnd).toBe(r.width);
        expect(directions.placedMagnitude).toBeLessThan(text.placedMagnitude + text.height);
    });

    it('dynamics-below-accents', async () => {
        // low notes with up stems: the accent sits below the note head, the dynamics below the accent
        const renderer = await render(`
            \\staff {score}
            :1 1.3{ac}{dy fp} | :1 0.2{ac}{dy fp} | :2 2.3{ac}{dy f} 1.1{ac}{dy p} | :1 3.4{ac}{dy mf}
        `);
        const staff = firstStaff(renderer);
        let checked = 0;
        for (const r of staff.barRenderers) {
            const dynamics = band(r, 'EffectDynamics', false);
            if (!dynamics) {
                continue;
            }
            const note = r.bar.voices[0].beats[0].notes[0];
            const accentBottom =
                r.getNoteY(note, NoteYPosition.Bottom) +
                r.smuflMetrics.onNoteEffectPadding +
                r.smuflMetrics.glyphHeights.get(MusicFontSymbol.ArticAccentAbove)!;
            expect(dynamics.placedMagnitude).toBeGreaterThanOrEqual(accentBottom - r.height);
            checked++;
        }
        expect(checked).toBe(3);
    });

    function expectTextAboveTiedSlur(renderer: ScoreRenderer): void {
        const staff = firstStaff(renderer);
        for (const r of staff.barRenderers) {
            const origin = r.bar.voices[0].beats[0].notes[0];
            const destination = origin.tieDestination!;
            expect(destination.beat.voice.bar).toBe(r.bar);
            // the slur is two straight lines through a peak a tie height above the middle of its chord
            const x1 = r.getBeatX(origin.beat, BeatXPosition.MiddleNotes);
            const y1 = r.getNoteY(origin, NoteYPosition.Top);
            const x2 = r.getBeatX(destination.beat, BeatXPosition.MiddleNotes);
            const y2 = r.getNoteY(destination, NoteYPosition.Top);
            const length = Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1));
            const peak = (y1 + y2) / 2 - (r.smuflMetrics.tieHeight * (x2 - x1)) / length;
            expect(peak).toBeLessThan(0);
            const text = band(r, 'EffectText', true)!;
            expect(text).toBeTruthy();
            expect(text.placedMagnitude).toBeGreaterThanOrEqual(-peak);
        }
    }

    it('beat-text-above-tied-bend-slur', async () => {
        // the bend is tied to the next note, its slur runs to the tie destination
        const renderer = await render(`
            \\staff {score}
            :2 7.3{b (0 4) txt "grad."} -.3 | 7.3{b (0 4) txt "grad."} -.3
        `);
        expectTextAboveTiedSlur(renderer);
    });

    it('beat-text-above-tied-whammy-slur', async () => {
        const renderer = await render(`
            \\staff {score}
            :2 7.3{tb (0 4) txt "grad."} -.3{tb (4 4)} | 7.3{tb (0 4) txt "grad."} -.3{tb (4 4)}
        `);
        expectTextAboveTiedSlur(renderer);
    });

    it('beat-text-above-tie', async () => {
        // high notes tie above; the text band lands outside the tie, the tie does not move for it
        const renderer = await render('\\staff {score} :4 A5{txt "dolce"} A5{t} r r');
        const r = firstStaff(renderer).barRenderers[0];
        const bow = r.bowGroupsOrNull![0][0];
        expect(bow.up).toBe(true);
        const piece = bow.pieces[0];
        expect(piece.top).toBeLessThan(0);
        const text = band(r, 'EffectText', true)!;
        expect(text.placedMagnitude).toBeGreaterThanOrEqual(-piece.top);
    });

    it('tab-and-numbered-articulations-above-curves', async () => {
        // the articulation band lands outside the effect slur in tab and the note slur in numbered; the curves keep
        // their place
        const tex = [
            '\\staff {tabs} :4 5.3{h ac} 7.3{ac} r r',
            '\\staff {numbered} :4 C5{slur s ac} D5{ac} E5{slur s} r'
        ];
        for (let t = 0; t < tex.length; t++) {
            const r = firstStaff(await render(tex[t])).barRenderers[0];
            const bow = r.bowGroupsOrNull![0][0];
            expect(bow.up, tex[t]).toBe(true);
            const articulations = band(r, 'EffectArticulations', true)!;
            expect(articulations, tex[t]).toBeTruthy();
            expect(articulations.placedMagnitude, tex[t]).toBeGreaterThanOrEqual(-bow.pieces[0].top);
        }
    });

    it('beat-text-on-other-staff-does-not-widen-the-bar', async () => {
        // each text alone fits its 16th; side by side in one row they would need more space
        const tex = `
            \\track "A" \\staff {score}
            :16 c4{txt "crescendo"} d4 e4 f4 c4 d4 e4 f4 c4 d4 e4 f4 c4 d4 e4 f4
            \\track "B" \\staff {score}
            :16 c4 d4{txt "dolcissimo"} e4 f4 c4 d4 e4 f4 c4 d4 e4 f4 c4 d4 e4 f4
        `;
        const horizontal = (settings: Settings, _score: Score) => {
            settings.display.layoutMode = LayoutMode.Horizontal;
        };
        const secondBeatX = (renderer: ScoreRenderer) => {
            const r = firstStaff(renderer).barRenderers[0];
            return r.getBeatX(r.bar.voices[0].beats[1], BeatXPosition.OnNotes);
        };
        const alone = secondBeatX(await render(tex, horizontal, [0]));
        const both = secondBeatX(await render(tex, horizontal, [0, 1]));
        expect(both).toBeCloseTo(alone, 1);
    });

    it('bracket-spike-reserved-once', async () => {
        // the bar number is placed above the bracket spike; the spike must not add its height again
        const renderer = await render(
            `
            \\tuningDisplayMode staff
            \\bracketExtendMode groupsimilarinstruments
            \\track "Guitar 1"
            \\staff { tabs }
            0.6.4 2.6.4 3.6.4 0.5.4 |
            \\track "Guitar 2"
            \\staff { tabs }
            0.6.4 2.6.4 3.6.4 0.5.4 |
        `,
            (settings, _score) => {
                settings.display.layoutMode = LayoutMode.Parchment;
            },
            [0, 1]
        );
        const staff = firstStaff(renderer);
        const spikeHeight = renderer.settings.display.resources.engravingSettings.glyphHeights.get(
            MusicFontSymbol.BracketTop
        )!;
        const barNumber = band(staff.barRenderers[0], 'BarNumber', true)!;
        expect(barNumber.placedMagnitude + barNumber.height).toBeGreaterThan(spikeHeight);
        expect(staff.topOverflow).toBeGreaterThan(spikeHeight);
        expect(staff.y).toBe(0);
    });

    it('lyrics-share-one-baseline', async () => {
        // low and high notes under the lyrics: the row stays on one baseline
        const renderer = await render(`
            \\lyrics "this is my life and more and more of it"
            \\staff {score}
            :4 3.3 5.3 7.3 8.3 | 1.1 20.1 20.1 20.1 | 3.6 0.6 3.6 0.6
        `);
        const staff = firstStaff(renderer);
        // the magnitude is the distance to the staff, the same for all bars of the row
        let magnitude = -1;
        let checked = 0;
        for (const r of staff.barRenderers) {
            const lyrics = band(r, 'EffectLyrics', false)!;
            expect(lyrics).toBeTruthy();
            if (checked === 0) {
                magnitude = lyrics.placedMagnitude;
            }
            expect(lyrics.placedMagnitude).toBe(magnitude);
            checked++;
        }
        expect(checked).toBe(3);
    });

    it('keeps shared verses clear of each other and of the part’s own lyrics', async () => {
        const renderer = await render(
            `
            \\track "Voice" \\staff {score}
            \\lyrics "Sing the mel-o-dy hold_ _ on"
            \\lyrics "One and two and three and four and"
            :8 C4 D4 E4 F4 G4 F4 E4 D4
            \\track "Drums" \\staff {score} \\instrument percussion
            \\lyrics "RH+RF LH RH LH"
            :4 (42 36) 38 42 38
            \\track "Guitar" \\staff {score tabs}
            :2 0.1 1.1
            `,
            (_, score) => {
                score.stylesheet.showFirstTrackLyrics = true;
            },
            [1, 2]
        );
        const bar = firstStaff(renderer).barRenderers[0];
        const shared = band(bar, 'SharedLyrics', false)!;
        const local = band(bar, 'EffectLyrics', false)!;
        expect(shared.height).toBeGreaterThan(local.height);
        expect(local.placedMagnitude).toBeGreaterThanOrEqual(shared.placedMagnitude + shared.height);
        expect(shared.glyphs.length).toBe(8);
        for (let i = 1; i < shared.glyphs.length; i++) {
            expect(shared.glyphs[i].getBoundingBoxLeft()).toBeGreaterThan(shared.glyphs[i - 1].getBoundingBoxRight());
        }
        renderer.destroy();
    });

    describe('lyrics-verse-rows', () => {
        // low and high notes, verses with different letters in every bar
        const verses = `
            \\lyrics "Joy to the world, the Lord is come! Let earth re-ceive her King"
            \\lyrics "He rules the world with truth and grace, And makes the na-tions prove"
        `;
        const notes = ':4 3.6 5.6 20.1 20.1 | 1.1 20.1 3.6 0.6 | 3.6 0.6 20.1 0.6 | 20.1 3.6 :2 0.1';

        function lyricBands(renderer: ScoreRenderer, effectId: string, top: boolean): EffectBand[] {
            const bands: EffectBand[] = [];
            for (const r of firstStaff(renderer).barRenderers) {
                const b = band(r, effectId, top);
                expect(b).toBeTruthy();
                bands.push(b!);
            }
            expect(bands.length).toBe(4);
            return bands;
        }

        it('below', async () => {
            const renderer = await render(`
                ${verses}
                \\staff {score}
                ${notes}
            `);
            const bands = lyricBands(renderer, 'EffectLyrics', false);
            // the rows start at the same distance to the staff and all bars reserve the full row height
            for (const b of bands) {
                expect(b.placedMagnitude).toBe(bands[0].placedMagnitude);
                expect(b.height).toBe(bands[0].height);
            }
        });

        it('above', async () => {
            const renderer = await render(`
                \\lyricsPlacement above
                ${verses}
                \\staff {score tabs}
                ${notes}
            `);
            const bands = lyricBands(renderer, 'EffectLyricsAbove', true);
            // a band above the staff grows upwards: its top is where the first row starts
            const rowTop = bands[0].placedMagnitude + bands[0].height;
            for (const b of bands) {
                expect(b.placedMagnitude + b.height).toBe(rowTop);
            }
        });

        // the second verse ends in the first bar, the other bars keep its row
        const shortSecondVerse = `
            \\lyrics "Joy to the world, the Lord is come! Let earth re-ceive her King"
            \\lyrics "He rules the world"
        `;

        it('verse-missing-in-bar-below', async () => {
            const renderer = await render(`
                ${shortSecondVerse}
                \\staff {score}
                ${notes}
            `);
            const bands = lyricBands(renderer, 'EffectLyrics', false);
            expect(bands[1].originalHeight).toBeLessThan(bands[0].originalHeight);
            for (const b of bands) {
                expect(b.placedMagnitude).toBe(bands[0].placedMagnitude);
                expect(b.height).toBe(bands[0].height);
            }
        });

        it('verse-missing-in-bar-above', async () => {
            const renderer = await render(`
                \\lyricsPlacement above
                ${shortSecondVerse}
                \\staff {score tabs}
                ${notes}
            `);
            const bands = lyricBands(renderer, 'EffectLyricsAbove', true);
            expect(bands[1].originalHeight).toBeLessThan(bands[0].originalHeight);
            const rowTop = bands[0].placedMagnitude + bands[0].height;
            for (const b of bands) {
                expect(b.placedMagnitude + b.height).toBe(rowTop);
            }
        });
    });

    describe('lyrics-runs', () => {
        function lyricGlyphs(r: BarRendererBase): EffectGlyph[] {
            const b = band(r, 'EffectLyrics', false);
            expect(b).toBeTruthy();
            return b!.glyphs;
        }

        it('extender-reaches-into-next-bar', async () => {
            const renderer = await render(`
                \\staff {score}
                \\lyrics "a b c love_ _ _ me"
                :4 C4 D4 E4 F4 | G4 A4 B4 C5
            `);
            const renderers = firstStaff(renderer).barRenderers;
            const first = renderers[0];
            const second = renderers[1];
            // the span of the line is reserved beyond the bar of its syllable, up to the last held note
            const range: EffectBandXRange = { xStart: 0, xEnd: 0 };
            expect(band(first, 'EffectLyrics', false)!.computeLocalXRange(range)).toBe(true);
            const lastHeld = second.bar.voices[0].beats[1];
            expect(range.xEnd).toBeCloseTo(second.x - first.x + second.getBeatX(lastHeld, BeatXPosition.PostNotes), 3);
            // the continuation beats occupy no space of their own, the bar stays linked to the previous one
            const continuations = lyricGlyphs(second);
            expect(Number.isNaN(continuations[0].getBoundingBoxLeft())).toBe(true);
            expect(Number.isNaN(continuations[1].getBoundingBoxLeft())).toBe(true);
            expect(band(second, 'EffectLyrics', false)!.isLinkedToPrevious).toBe(true);
            expect(band(first, 'EffectLyrics', false)!.isLinkedToPrevious).toBe(false);
        });

        it('held-syllable-starts-at-notehead', async () => {
            const renderer = await render(`
                \\staff {score}
                \\lyrics "love_ _ me"
                :4 C4 D4 E4 F4
            `);
            const r = firstStaff(renderer).barRenderers[0];
            const held = lyricGlyphs(r)[0];
            expect(held.getBoundingBoxLeft()).toBeCloseTo(r.getBeatX(held.beat!, BeatXPosition.OnNotes), 3);
            const centered = lyricGlyphs(r)[2];
            expect(centered.x - centered.getBoundingBoxLeft()).toBeCloseTo(
                centered.getBoundingBoxRight() - centered.x,
                3
            );
        });

        it('hyphen-reserve', async () => {
            const renderer = await render(`
                \\staff {score}
                \\lyrics "re-ceive re ceive"
                :4 C4 D4 E4 F4
            `);
            const glyphs = lyricGlyphs(firstStaff(renderer).barRenderers[0]);
            const hyphenated = glyphs[0];
            const plain = glyphs[2];
            // the same syllable, with room for the hyphen to its right
            expect(hyphenated.x - hyphenated.getBoundingBoxLeft()).toBeCloseTo(plain.x - plain.getBoundingBoxLeft(), 3);
            expect(hyphenated.getBoundingBoxRight() - hyphenated.x).toBeGreaterThan(
                plain.getBoundingBoxRight() - plain.x
            );
        });

        /**
         * An attribute of the hyphens the glyph paints: x for their centres relative to its renderer, y for their
         * baselines.
         */
        function paintedHyphens(glyph: EffectGlyph, attribute: string = 'x'): number[] {
            const canvas = new CssFontSvgCanvas();
            canvas.settings = new Settings();
            canvas.beginRender(2000, 1000);
            glyph.paint(0, 0, canvas);
            const svg = canvas.endRender() as string;
            const values: number[] = [];
            const marker = '<text ';
            const key = `${attribute}="`;
            let i = svg.indexOf(marker);
            while (i >= 0) {
                const close = svg.indexOf('</text>', i);
                if (svg.substring(close - 2, close) === '>-') {
                    const start = svg.indexOf(key, i) + key.length;
                    values.push(Number.parseFloat(svg.substring(start, svg.indexOf('"', start))));
                }
                i = svg.indexOf(marker, close);
            }
            return values;
        }

        /**
         * Expects the hyphens spread evenly between the beat anchors of two syllables (the glyph x), up to 16 staff
         * spaces apart, and kept clear of the syllable texts, both centred on their beats.
         */
        function expectBetweenSyllables(
            renderer: ScoreRenderer,
            r: BarRendererBase,
            first: EffectGlyph,
            firstText: string,
            second: EffectGlyph,
            secondText: string,
            xs: number[]
        ): void {
            const canvas = renderer.canvas!;
            canvas.font = (first as LyricsGlyph).font;
            const space = r.smuflMetrics.oneStaffSpace;
            const pad = space * 0.25;
            const hyphen = canvas.measureText('-').width;
            const min = first.x + canvas.measureText(firstText).width / 2 + pad + hyphen / 2;
            const max = second.x - canvas.measureText(secondText).width / 2 - pad - hyphen / 2;
            const span = second.x - first.x;
            expect(xs.length).toBe(Math.max(1, Math.floor(span / (16 * space))));
            for (let i = 0; i < xs.length; i++) {
                const regular = first.x + ((i + 1) * span) / (xs.length + 1);
                expect(xs[i]).toBeCloseTo(Math.min(Math.max(regular, min), max), 3);
            }
        }

        it('hyphens-between-neighbouring-notes', async () => {
            // one wide bar: the width of the gap between the syllables decides the count, not the duration
            const renderer = await render(
                `
                \\staff {score}
                \\lyrics "Lie-be"
                :2 C4 D4 | :1 C4
                `,
                (settings, _score) => {
                    settings.display.barsPerRow = 1;
                }
            );
            const r = firstStaff(renderer).barRenderers[0];
            const glyphs = lyricGlyphs(r);
            const xs = paintedHyphens(glyphs[0]);
            const space = r.smuflMetrics.oneStaffSpace;
            // a stretched bar: several hyphens between neighbouring notes
            expect(glyphs[1].x - glyphs[0].x).toBeGreaterThan(48 * space);
            expect(xs.length >= 3).toBe(true);
            expectBetweenSyllables(renderer, r, glyphs[0], 'Lie', glyphs[1], 'be', xs);
        });

        it('hyphen-centred-between-syllables-over-melisma', async () => {
            // the notes of the melisma between the syllables do not move the hyphen
            const renderer = await render(`
                \\staff {score}
                \\lyrics "Lie- - - be! Was ist"
                :16 C5 D5 E5 :8 D5 :4 C5 B4
            `);
            const r = firstStaff(renderer).barRenderers[0];
            const glyphs = lyricGlyphs(r);
            const xs = paintedHyphens(glyphs[0]);
            expectBetweenSyllables(renderer, r, glyphs[0], 'Lie', glyphs[3], 'be!', xs);
        });

        it('hyphens-aligned-across-verses', async () => {
            // verses on the same beats put their hyphens at the same places, whatever the width of their syllables
            const renderer = await render(`
                \\staff {score}
                \\lyrics "Jung- - - frau"
                \\lyrics "Un- - - be-"
                \\lyrics "Rei- - - ne"
                :4 C5 :16 D5 E5 F5 G5 :2 A5
            `);
            const r = firstStaff(renderer).barRenderers[0];
            const xs = paintedHyphens(lyricGlyphs(r)[0]);
            expect(xs.length % 3).toBe(0);
            const perVerse = xs.length / 3;
            const ys = paintedHyphens(lyricGlyphs(r)[0], 'y');
            for (let i = 0; i < perVerse; i++) {
                expect(xs[perVerse + i]).toBeCloseTo(xs[i], 3);
                expect(xs[2 * perVerse + i]).toBeCloseTo(xs[i], 3);
                expect(ys[perVerse + i]).toBeGreaterThan(ys[i]);
            }
        });

        it('empty-syllables-occupy-nothing', async () => {
            // notes without a syllable before the first one: no glyph, the row starts at the first syllable
            const renderer = await render(`
                \\staff {score}
                \\lyrics "  a b"
                :4 C4 {dy mf} D4 E4 F4
            `);
            const r = firstStaff(renderer).barRenderers[0];
            const glyphs = lyricGlyphs(r);
            expect(glyphs.length).toBe(2);
            const range: EffectBandXRange = { xStart: 0, xEnd: 0 };
            expect(band(r, 'EffectLyrics', false)!.computeLocalXRange(range)).toBe(true);
            expect(range.xStart).toBeCloseTo(glyphs[0].getBoundingBoxLeft(), 3);
        });

        it('hyphen-in-narrow-gap', async () => {
            // a narrow gap between fast notes still gets one hyphen
            const renderer = await render(`
                \\staff {score}
                \\lyrics "a-b"
                :16 C4 D4 E4 F4 G4 A4 B4 C5 C4 D4 E4 F4 G4 A4 B4 C5
            `);
            const r = firstStaff(renderer).barRenderers[0];
            const glyphs = lyricGlyphs(r);
            const xs = paintedHyphens(glyphs[0]);
            expect(xs.length).toBe(1);
            expect(xs[0]).toBeGreaterThan(glyphs[0].x);
            expect(xs[0]).toBeLessThan(glyphs[1].getBoundingBoxLeft());
        });
    });

    it('slur-labels-not-in-lyrics-row', async () => {
        // the lyrics row is below the staff, slide and hammer-on labels above it
        const renderer = await render(`
            \\lyrics "this is my life"
            \\staff {score}
            :4 10.3 12.3{h} 14.3 7.3{sl} | 9.3 r r r
        `);
        const staff = firstStaff(renderer);
        let labels = 0;
        for (const r of staff.barRenderers) {
            for (const b of r.bottomEffects.bands) {
                expect(b.isEmpty || b.info.effectId === 'EffectLyrics' || b.info.effectId === 'EffectDynamics').toBe(
                    true
                );
            }
            for (const b of r.topEffects.bands) {
                if (!b.isEmpty && b.info.effectId !== 'BarNumber') {
                    labels++;
                }
            }
        }
        expect(labels).toBeGreaterThan(0);
        expect(band(staff.barRenderers[0], 'EffectLyrics', false)).toBeTruthy();
    });

    it('slur-label-across-a-break-ends-at-the-hanging-piece', async () => {
        // the pull-off of beat 4 continues on the next system: its label range ends where the arc's piece ends
        const renderer = await render('\\staff {tabs} :4 r r 5.3{h} 7.3{h} | 5.3 r r r', settings => {
            settings.display.barsPerRow = 1;
        });
        const staff = firstStaff(renderer);
        const r = staff.barRenderers[0];
        const labelBand = band(r, 'EffectHammerOnPullOffText', true)!;
        const labels = labelBand.glyphs;
        expect(labels.length).toBe(2);
        expect(staff.openBows.length).toBe(1);
        const piece = staff.openBows[0].pieces[0];
        const pull = labels[1] as EffectGlyph;
        expect(r.x + pull.getPlacementClearanceRight()).toBeCloseTo(piece.right, 3);
        expect(piece.right).toBeLessThan(r.x + r.width);
        // labels sit outside the arc they label
        for (const g of labels) {
            expect(labelBand.y + g.y + g.height - staff.topOverflow).toBeLessThanOrEqual(piece.top + 0.01);
        }
    });

    describe('lyrics-placement', () => {
        /**
         * @returns the staves and sides with a lyrics band in the first bar, as `staffId-top` or `staffId-bottom`
         */
        async function lyricsBands(placement: string, staff: string): Promise<string[]> {
            const renderer = await render(`
                ${placement ? `\\lyricsPlacement ${placement}` : ''}
                \\lyrics "this is my life"
                \\staff {${staff}}
                :4 3.3 5.3 7.3 8.3
            `);
            const locations: string[] = [];
            for (const renderStaff of renderer.layout!.systems[0].allStaves) {
                const r = renderStaff.barRenderers[0];
                for (const top of [true, false]) {
                    for (const effectId of ['EffectLyrics', 'EffectLyricsAbove']) {
                        if (band(r, effectId, top)) {
                            locations.push(`${renderStaff.staffId}-${top ? 'top' : 'bottom'}`);
                        }
                    }
                }
            }
            return locations;
        }

        it('below-default-score-tab', async () => {
            expect(await lyricsBands('', 'score tabs')).toEqual(['score-bottom']);
        });

        it('below-score-tab', async () => {
            expect(await lyricsBands('below', 'score tabs')).toEqual(['score-bottom']);
        });

        it('below-tab', async () => {
            expect(await lyricsBands('below', 'tabs')).toEqual(['tab-bottom']);
        });

        it('below-score', async () => {
            expect(await lyricsBands('below', 'score')).toEqual(['score-bottom']);
        });

        it('below-slash', async () => {
            expect(await lyricsBands('below', 'slash')).toEqual(['slash-bottom']);
        });

        it('above-score-tab', async () => {
            expect(await lyricsBands('above', 'score tabs')).toEqual(['score-top']);
        });

        it('above-tab', async () => {
            expect(await lyricsBands('above', 'tabs')).toEqual(['tab-top']);
        });

        it('above-slash-tab', async () => {
            // tabs come before slash in the staff cascade
            expect(await lyricsBands('above', 'slash tabs')).toEqual(['tab-top']);
        });

        it('hidden', async () => {
            expect((await lyricsBands('hidden', 'score tabs')).length).toBe(0);
            expect((await lyricsBands('hidden', 'tabs')).length).toBe(0);
            expect((await lyricsBands('hidden', 'score')).length).toBe(0);
        });
    });

    it('key-signature-skyline-per-accidental', async () => {
        // the flats of A flat major sit at different heights, each takes only its own width
        const renderer = await render(`
            \\ks Ab
            \\staff {score}
            :1 C5
        `);
        const r = firstStaff(renderer).barRenderers[0];
        const heights: number[] = [];
        r.preBeatLocalSkyline.upSky.forEachSegment((_xStart, _xEnd, height) => {
            if (height > 0) {
                heights.push(height);
            }
        });
        // barline, clef, then E flat and D flat (the flats reaching above the staff) each on their own
        expect(heights.length).toBe(4);
        expect(heights[3]).toBeLessThan(heights[2]);
    });

    it('let-ring-above-tab-bend', async () => {
        const renderer = await render(`
            \\staff {tabs}
            :4 7.3{b (0 4) lr} -.3{lr} 7.3{lr} 7.3{lr}
        `);
        const r = firstStaff(renderer).barRenderers[0];
        const letRing = band(r, 'EffectLetRing', true)!;
        expect(letRing).toBeTruthy();
        // the bend (with its "full" label) is the only content above this tab staff (overflow is rounded up)
        expect(r.contentTopOverflow).toBeGreaterThan(20);
        expect(letRing.placedMagnitude).toBeGreaterThanOrEqual(r.contentTopOverflow - 1);
    });

    it('tab-bend-skyline-follows-curve', async () => {
        // the bend curve starts at the note and only rises at its end: the skyline must not claim the peak height over it
        const renderer = await render(`
            \\staff {tabs}
            :2 7.3{b (0 4)} 7.3
        `);
        const r = firstStaff(renderer).barRenderers[0];
        const note = r.bar.voices[0].beats[0].notes[0];
        const curveStart = r.getNoteX(note, NoteXPosition.Right);
        const sky = r.barLocalSkyline.upSky;
        const peak = sky.maxHeight();
        expect(peak).toBeGreaterThan(20);
        expect(sky.maxHeightInRange(curveStart, curveStart + 5)).toBeLessThan(peak / 2);
    });
});
