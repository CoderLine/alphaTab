/** @target web */
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Color } from '@coderline/alphatab/model/Color';
import type { Score } from '@coderline/alphatab/model/Score';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import type { BarBounds } from '@coderline/alphatab/rendering/utils/BarBounds';
import { BoundsLookup } from '@coderline/alphatab/rendering/utils/BoundsLookup';
import { BoundsLookupWire } from '@coderline/alphatab/rendering/utils/BoundsLookupWire';
import { BoundsLookupWireWriter } from '@coderline/alphatab/rendering/utils/BoundsLookupWireWriter';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';
import { VisualTestHelper } from '../visualTests/VisualTestHelper';

// Bar bounds report the staff kind of the bar and the positions of its staff lines, identical to the lines
// the renderer draws, in the main thread, through the worker wire format and through JSON.
describe('BoundsLookupStaffLines', () => {
    // one staff in all four staff kinds, a staff with accidentals and an empty bar and a four-string
    // tablature; with up to two tracks the staff lines are drawn without the attribution
    const tex = `
        \\track "all" \\staff {score tabs slash numbered} \\tuning (E4 B3 G3 D3 A2 E2)
            0.1.4 5.3.4 3.6.2 | 3.3.8{gr} 3.3.4 r.2. | 1.1.4 (2.2 3.3).4 1.1.2
        \\track "other"
            \\staff {score} C#4.4 Db4.4 C4.2 | | \\voice r.2 C4.2
            \\staff {tabs} \\tuning (G2 D2 A1 E1) 1.1.4 2.4.4 3.2.2 | 1.3.1 | 2.1.1
    `;
    const staffLineColor = new Color(1, 2, 3, 255);

    interface Rendered {
        score: Score;
        renderer: ScoreRenderer;
        partials: RenderFinishedEventArgs[];
    }

    async function render(scale: number, wire: boolean): Promise<Rendered> {
        await VisualTestHelper.prepareAlphaSkia();
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.core.engine = 'svg';
        settings.core.includeNoteBounds = true;
        settings.display.scale = scale;
        settings.display.resources.staffLineColor = staffLineColor;
        const score = ScoreLoader.loadAlphaTex(tex, settings);
        const renderer = new ScoreRenderer(settings);
        if (wire) {
            renderer.boundsWriter = new BoundsLookupWireWriter();
        }
        renderer.width = 1300;
        const partials: RenderFinishedEventArgs[] = [];
        renderer.partialRenderFinished.on(e => partials.push(e));
        renderer.renderScore(
            score,
            score.tracks.map(t => t.index)
        );
        return { score, renderer, partials };
    }

    function allBars(lookup: BoundsLookup): BarBounds[] {
        const bars: BarBounds[] = [];
        for (const system of lookup.staffSystems) {
            for (const masterBar of system.bars) {
                for (const bar of masterBar.bars) {
                    bars.push(bar);
                }
            }
        }
        return bars;
    }

    function lineCount(bar: BarBounds): number {
        switch (bar.staffId) {
            case 'score':
                return bar.bar.staff.standardNotationLineCount;
            case 'tab':
                return bar.bar.staff.tuning.length;
            case 'slash':
                return 1;
            default:
                return 0;
        }
    }

    /**
     * The rectangles drawn in the staff line colour, in absolute coordinates.
     */
    function staffLineRects(rendered: Rendered): number[][] {
        const fill = `fill="${staffLineColor.rgba}"`;
        const rects: number[][] = [];
        for (const partial of rendered.partials) {
            for (const m of (partial.renderResult as string).matchAll(
                /<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" ([^>]*)\/>/g
            )) {
                if (m[5].includes(fill)) {
                    rects.push([partial.x + Number(m[1]), partial.y + Number(m[2]), Number(m[3]), Number(m[4])]);
                }
            }
        }
        return rects;
    }

    /**
     * The middle of every staff line stroke drawn across the given bar, top to bottom; ledger lines excluded.
     */
    function drawnLinesOf(bar: BarBounds, rects: number[][]): number[] {
        const x = bar.realBounds.x;
        const w = bar.realBounds.w;
        const top = bar.realBounds.y - bar.lineSpacing / 2;
        const bottom = bar.realBounds.y + bar.realBounds.h + bar.lineSpacing / 2;
        const lines: number[] = [];
        for (const [rx, ry, rw, rh] of rects) {
            const middle = ry + rh / 2;
            if (rx < x + w && rx + rw > x && middle >= top && middle <= bottom && rh < rw) {
                if (!lines.some(l => Math.abs(l - middle) < 0.001)) {
                    lines.push(middle);
                }
            }
        }
        return lines.sort((a, b) => a - b);
    }

    function expectLinesAsRendered(rendered: Rendered, bars: BarBounds[]) {
        const rects = staffLineRects(rendered);
        for (const bar of bars) {
            const label = `${bar.bar.staff.track.name} ${bar.bar.staff.index} ${bar.staffId} bar ${bar.bar.index}`;
            const expected: number[] = [];
            for (let line = 0; line < lineCount(bar); line++) {
                expected.push(bar.getLineY(line));
            }
            const drawn = drawnLinesOf(bar, rects);
            expect(drawn.length, label).toBe(expected.length);
            for (let i = 0; i < expected.length; i++) {
                expect(drawn[i], label).toBeCloseTo(expected[i], 3);
            }
        }
    }

    function expectSameLines(label: string, actual: BarBounds[], expected: BarBounds[]) {
        expect(actual.length, label).toBe(expected.length);
        for (let i = 0; i < expected.length; i++) {
            // compared by index: the renders may use different instances of the score
            expect(actual[i].bar.index, label).toBe(expected[i].bar.index);
            expect(actual[i].bar.staff.index, label).toBe(expected[i].bar.staff.index);
            expect(actual[i].bar.staff.track.index, label).toBe(expected[i].bar.staff.track.index);
            expect(actual[i].staffId, label).toBe(expected[i].staffId);
            expect(actual[i].firstLineY, label).toBe(expected[i].firstLineY);
            expect(actual[i].lineSpacing, label).toBe(expected[i].lineSpacing);
        }
    }

    it('tells-score-and-tab-of-a-staff-apart', async () => {
        const rendered = await render(1, false);
        const staff = rendered.score.tracks[0].staves[0];
        const firstMasterBar = rendered.renderer.boundsLookup!.staffSystems[0].bars[0];
        const bars = firstMasterBar.bars.filter(b => b.bar.staff === staff);
        expect(bars.map(b => b.staffId)).toEqual(['slash', 'score', 'numbered', 'tab']);
        for (const b of bars) {
            expect(b.bar).toBe(staff.bars[0]);
        }
        const other = firstMasterBar.bars.filter(b => b.bar.staff.track.index === 1);
        expect(other.map(b => b.staffId)).toEqual(['score', 'tab']);
    });

    for (const scale of [1, 1.5]) {
        it(`reports-the-rendered-staff-lines-scale-${scale}`, async () => {
            const rendered = await render(scale, false);
            const bars = allBars(rendered.renderer.boundsLookup!);
            // four staff kinds of the first track, one staff each of the others
            expect(bars.length).toBe(rendered.score.masterBars.length * 6);
            expectLinesAsRendered(rendered, bars);
        });

        it(`reports-the-rendered-staff-lines-through-the-worker-scale-${scale}`, async () => {
            const objects = await render(scale, false);
            const wired = await render(scale, true);
            const writer = wired.renderer.boundsWriter as BoundsLookupWireWriter;
            const decoded = BoundsLookupWire.decode(structuredClone(writer.encode()!), wired.score);
            decoded.finish();
            const expected = allBars(objects.renderer.boundsLookup!);
            const actual = allBars(decoded);
            expectSameLines('wire', actual, expected);
            expectLinesAsRendered(wired, actual);
        });

        it(`reports-the-rendered-staff-lines-through-json-scale-${scale}`, async () => {
            const rendered = await render(scale, false);
            const lookup = rendered.renderer.boundsLookup!;
            const restored = BoundsLookup.fromJson(lookup.toJson(), rendered.score)!;
            restored.finish();
            expectSameLines('json', allBars(restored), allBars(lookup));
            expectLinesAsRendered(rendered, allBars(restored));
        });
    }

    it('places-tab-notes-on-their-string-lines', async () => {
        const rendered = await render(1, false);
        for (const bar of allBars(rendered.renderer.boundsLookup!)) {
            if (bar.staffId !== 'tab') {
                continue;
            }
            const strings = bar.bar.staff.tuning.length;
            for (const beat of bar.beats) {
                for (const note of beat.notes ?? []) {
                    // string 1 is the lowest string, drawn as the bottom line
                    const middle = note.noteHeadBounds.y + note.noteHeadBounds.h / 2;
                    expect(Math.abs(middle - bar.getLineY(strings - note.note.string))).toBeLessThan(
                        bar.lineSpacing * 0.25
                    );
                }
            }
        }
    });

    // The beat area starts behind the bar's clef, key and time signature. All staves of a master bar share
    // it, and the beat (or empty-voice placeholder) needing the most space in front of its first note
    // starts there; other staves and voices start their first beat further right.
    it('starts-the-beat-area-at-the-leftmost-beat-of-the-master-bar', async () => {
        const rendered = await render(1, false);
        const layout = rendered.renderer.layout!;
        let laterFirstBeats = 0;
        for (const system of rendered.renderer.boundsLookup!.staffSystems) {
            for (const masterBar of system.bars) {
                let beatAreaX = Number.POSITIVE_INFINITY;
                for (const bar of masterBar.bars) {
                    for (const beat of bar.beats) {
                        beatAreaX = Math.min(beatAreaX, beat.realBounds.x);
                    }
                }
                for (const bar of masterBar.bars) {
                    const renderer: BarRendererBase = layout.getRendererForBar(bar.staffId, bar.bar)!;
                    expect(bar.realBounds.x + renderer.beatGlyphsStart).toBeCloseTo(beatAreaX, 5);
                    // voice 0 is always listed (an empty voice with a placeholder), its beats tile the beat area
                    const voice0 = bar.beats.filter(b => b.beat.voice.index === 0);
                    expect(voice0.length).toBeGreaterThan(0);
                    for (let i = 1; i < voice0.length; i++) {
                        const previous = voice0[i - 1].realBounds;
                        expect(previous.x + previous.w).toBeCloseTo(voice0[i].realBounds.x, 5);
                    }
                    if (voice0[0].realBounds.x > beatAreaX + 0.001) {
                        laterFirstBeats++;
                    }
                }
            }
        }
        // the accidentals and the empty bar of the last track
        expect(laterFirstBeats).toBeGreaterThan(0);
    });
});
