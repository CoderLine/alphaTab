/**
 * Playback highlighting marks the SVG groups of the playing beat ({@link BeatContainerGlyph.getGroupId}); a bow piece colours with the beat whose
 * group holds its path. Uses prototype monkey-patching and the SVG output, so web-only.
 *
 * @target web
 */
import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Score } from '@coderline/alphatab/model/Score';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { type Bow, BowKind, BowPiece } from '@coderline/alphatab/rendering/bows/Bow';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import { NumberedBarRenderer } from '@coderline/alphatab/rendering/NumberedBarRenderer';
import { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { SlashBarRenderer } from '@coderline/alphatab/rendering/SlashBarRenderer';
import { TabBarRenderer } from '@coderline/alphatab/rendering/TabBarRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('BowHighlightGroupsTests', () => {
    // bars 1-2 | 3-4 | 5-6 | 7-8 | 9 per system
    const tex = `
        \\track "G"
        \\staff {score tabs slash numbered}
        3.3{slur s1}.4 5.3.4 7.3.4 8.3{slur s1}.4 |
        5.2.2 5.2{t}.2 |
        5.2{t}.2 7.3{h}.4 9.3.4 |
        3.4{slur s2}.1 |
        r.1 | r.1 |
        5.4{slur s2}.1 |
        5.3{b (0 4)}.4 5.3{t}.4 5.3{t}.2 |
        5.3.1
    `;

    interface Painted {
        part: number;
        groups: string[];
        content: string;
    }

    let score: Score;
    const bows: { staffId: string; bow: Bow }[] = [];
    const painted = new Map<BowPiece, Painted[]>();

    beforeAll(async () => {
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.core.engine = 'svg';
        settings.display.barsPerRow = 2;
        score = await VisualTestHelper.loadTex(tex, settings);

        const pieces: BowPiece[] = [];
        const paint = BowPiece.prototype.paint;
        BowPiece.prototype.paint = function (this: BowPiece, cx: number, cy: number, canvas: ICanvas) {
            canvas.beginGroup(`piece${pieces.length}`);
            pieces.push(this);
            paint.call(this, cx, cy, canvas);
            canvas.endGroup();
        };
        const parts: string[] = [];
        try {
            const renderer = new ScoreRenderer(settings);
            renderer.width = 1000;
            renderer.error.on(e => {
                throw e;
            });
            renderer.partialRenderFinished.on(r => {
                if (r.renderResult) {
                    parts.push(r.renderResult as string);
                }
            });
            renderer.renderScore(score, [0]);

            const seen = new Set<Bow>();
            for (const system of renderer.layout!.systems) {
                for (const staff of system.allStaves) {
                    for (const r of staff.barRenderers) {
                        for (const list of r.bowGroupsOrNull ?? []) {
                            for (const b of list) {
                                if (!seen.has(b)) {
                                    seen.add(b);
                                    bows.push({ staffId: staff.staffId, bow: b });
                                }
                            }
                        }
                    }
                }
            }
        } finally {
            BowPiece.prototype.paint = paint;
        }

        for (let part = 0; part < parts.length; part++) {
            const svg = parts[part];
            const stack: { cls: string; start: number }[] = [];
            const re = /<g[^>]*>|<\/g>/g;
            let m: RegExpExecArray | null = re.exec(svg);
            while (m !== null) {
                if (m[0] === '</g>') {
                    const open = stack.pop()!;
                    const marker = /^piece(\d+)$/.exec(open.cls);
                    if (marker) {
                        const piece = pieces[Number.parseInt(marker[1], 10)];
                        const list = painted.get(piece) ?? [];
                        list.push({
                            part,
                            groups: stack.map(g => g.cls).filter(c => /^_[0-9a-z]+$/.test(c)),
                            content: svg.substring(open.start, m.index)
                        });
                        painted.set(piece, list);
                    }
                } else {
                    const cls = /class="([^"]*)"/.exec(m[0]);
                    stack.push({ cls: cls ? cls[1] : '', start: m.index + m[0].length });
                }
                m = re.exec(svg);
            }
        }
    });

    afterAll(() => {
        bows.length = 0;
        painted.clear();
    });

    function beat(bar: number, index: number): Beat {
        return score.tracks[0].staves[0].bars[bar - 1].voices[0].beats[index - 1];
    }

    function bowOf(staffId: string, kind: BowKind, start: Beat, end: Beat): Bow {
        const found = bows.filter(
            b => b.staffId === staffId && b.bow.kind === kind && b.bow.startBeat === start && b.bow.endBeat === end
        );
        expect(found.length).toBe(1);
        return found[0].bow;
    }

    /** The one paint of `piece`: its partial render and the beat groups around its path. */
    function paintOf(piece: BowPiece | null): Painted {
        expect(piece).not.toBeNull();
        const list = painted.get(piece!) ?? [];
        expect(list.length).toBe(1);
        expect(list[0].content).toContain('<path');
        return list[0];
    }

    function group(b: Beat): string[] {
        return [BeatContainerGlyph.getGroupId(b)];
    }

    it('within-system-tie-in-origin-group', () => {
        for (const staffId of [ScoreBarRenderer.StaffId, SlashBarRenderer.StaffId, NumberedBarRenderer.StaffId]) {
            const tie = bowOf(staffId, BowKind.Tie, beat(2, 1), beat(2, 2));
            expect(tie.pieces.length).toBe(1);
            expect(tie.endPiece).toBeNull();
            expect(paintOf(tie.pieces[0]).groups).toEqual(group(beat(2, 1)));
        }
    });

    it('tie-across-break-in-origin-and-destination-group', () => {
        for (const staffId of [ScoreBarRenderer.StaffId, SlashBarRenderer.StaffId, NumberedBarRenderer.StaffId]) {
            const tie = bowOf(staffId, BowKind.Tie, beat(2, 2), beat(3, 1));
            expect(tie.pieces.length).toBe(2);
            expect(tie.endPiece).toBe(tie.pieces[1]);
            const first = paintOf(tie.pieces[0]);
            const last = paintOf(tie.endPiece);
            expect(first.groups).toEqual(group(beat(2, 2)));
            expect(last.groups).toEqual(group(beat(3, 1)));
            expect(last.part).toBe(first.part + 1);
        }
    });

    it('slur-across-beats-in-start-group', () => {
        for (const staffId of [ScoreBarRenderer.StaffId, NumberedBarRenderer.StaffId]) {
            const slur = bowOf(staffId, BowKind.Slur, beat(1, 1), beat(1, 4));
            expect(slur.pieces.length).toBe(1);
            expect(paintOf(slur.pieces[0]).groups).toEqual(group(beat(1, 1)));
        }
    });

    it('slur-passing-a-system-outside-any-group', () => {
        const slur = bowOf(ScoreBarRenderer.StaffId, BowKind.Slur, beat(4, 1), beat(7, 1));
        expect(slur.pieces.length).toBe(3);
        expect(slur.endPiece).toBe(slur.pieces[2]);
        const first = paintOf(slur.pieces[0]);
        const passing = paintOf(slur.pieces[1]);
        const last = paintOf(slur.pieces[2]);
        expect(first.groups).toEqual(group(beat(4, 1)));
        expect(passing.groups).toEqual([]);
        expect(last.groups).toEqual(group(beat(7, 1)));
        expect(passing.part).toBe(first.part + 1);
        expect(last.part).toBe(first.part + 2);
    });

    it('effect-slur-in-start-group', () => {
        for (const staffId of [ScoreBarRenderer.StaffId, TabBarRenderer.StaffId]) {
            const slur = bowOf(staffId, BowKind.Slur, beat(3, 2), beat(3, 3));
            expect(slur.pieces.length).toBe(1);
            expect(paintOf(slur.pieces[0]).groups).toEqual(group(beat(3, 2)));
        }
    });

    it('held-bend-tie-filled-in-origin-group', () => {
        // the tie holding the bent pitch after the tied bend is an ordinary tie (T13)
        const tie = bowOf(ScoreBarRenderer.StaffId, BowKind.Tie, beat(8, 2), beat(8, 3));
        const p = paintOf(tie.pieces[0]);
        expect(p.groups).toEqual(group(beat(8, 2)));
        expect(p.content).toContain('style="stroke: none"');
    });

    it('tied-bend-plain-tie-on-slash-and-numbered', () => {
        // the score's bend glyph carries the held note; slash and numbered draw none, so the tie stays (T1)
        expect(
            bows.filter(
                b =>
                    b.staffId === ScoreBarRenderer.StaffId &&
                    b.bow.kind === BowKind.Tie &&
                    b.bow.startBeat === beat(8, 1)
            ).length
        ).toBe(0);
        for (const staffId of [SlashBarRenderer.StaffId, NumberedBarRenderer.StaffId]) {
            const tie = bowOf(staffId, BowKind.Tie, beat(8, 1), beat(8, 2));
            const p = paintOf(tie.pieces[0]);
            expect(p.groups).toEqual(group(beat(8, 1)));
            expect(p.content).toContain('style="stroke: none"');
        }
    });
});
