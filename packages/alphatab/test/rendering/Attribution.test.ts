import { AttributionPosition, AttributionSide } from '@coderline/alphatab/DisplaySettings';
import { SettingsSerializer } from '@coderline/alphatab/generated/SettingsSerializer';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { Score } from '@coderline/alphatab/model/Score';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import { CssFontSvgCanvas } from '@coderline/alphatab/platform/svg/CssFontSvgCanvas';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import type { EffectBand, EffectBandXRange } from '@coderline/alphatab/rendering/EffectBand';
import { EffectBarGlyphSizing } from '@coderline/alphatab/rendering/EffectBarGlyphSizing';
import { AttributionGlyph } from '@coderline/alphatab/rendering/glyphs/AttributionGlyph';
import type { RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Skyline } from '@coderline/alphatab/rendering/skyline/Skyline';
import { SkylineScratch } from '@coderline/alphatab/rendering/skyline/SkylineScratch';
import { RenderStaff } from '@coderline/alphatab/rendering/staves/RenderStaff';
import { ScrambledPath } from '@coderline/alphatab/rendering/utils/ScrambledPath';
import { Settings } from '@coderline/alphatab/Settings';
import { StaveProfile } from '@coderline/alphatab/StaveProfile';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class AttributionRenderHints implements RenderHints {
    public reuseViewport?: boolean;
    public firstChangedMasterBar?: number;
}

/**
 * @internal
 */
class AttributionTestRun {
    public readonly settings: Settings;
    public readonly renderer: ScoreRenderer;
    public readonly layouts: RenderFinishedEventArgs[] = [];
    public readonly results: Map<string, RenderFinishedEventArgs> = new Map<string, RenderFinishedEventArgs>();

    public constructor(settings: Settings) {
        this.settings = settings;
        this.renderer = new ScoreRenderer(settings);
        this.renderer.partialLayoutFinished.on(e => {
            this.layouts.push(e);
        });
        this.renderer.partialRenderFinished.on(e => {
            this.results.set(e.id, e);
        });
        this.renderer.error.on(e => {
            throw e;
        });
    }

    public renderAllLazy(): void {
        for (const e of this.layouts) {
            this.renderer.renderResult(e.id);
        }
    }

    public get markColor(): string {
        return this.settings.display.resources.staffLineColor.rgba;
    }

    /**
     * The path data of every staff-line-coloured path, grouped by partial. Staff lines are rects unless the
     * attribution is filled together with them, so these are exactly the attribution paths.
     */
    public markPaths(): Map<string, string[]> {
        const marks = new Map<string, string[]>();
        for (const [id, e] of this.results) {
            const paths = AttributionTestRun.coloredPaths(e.renderResult as string, this.markColor);
            if (paths.length > 0) {
                marks.set(id, paths);
            }
        }
        return marks;
    }

    public allMarkPaths(): string[] {
        const all: string[] = [];
        for (const [_, paths] of this.markPaths()) {
            for (const p of paths) {
                all.push(p);
            }
        }
        return all;
    }

    public singleOwner(): BarRendererBase {
        const owners = this.owners();
        expect(owners.length).toBe(1);
        return owners[0];
    }

    public owners(): BarRendererBase[] {
        const owners: BarRendererBase[] = [];
        for (const system of this.renderer.layout!.systems) {
            for (const staff of system.allStaves) {
                for (const r of staff.barRenderers) {
                    if (r.attribution) {
                        owners.push(r);
                    }
                }
            }
        }
        return owners;
    }

    /**
     * Expects exactly one attribution, on the top staff of the first system, ending at `expectedBarIndex`
     * (default: the last bar of the first system).
     */
    public expectSingleMark(expectedBarIndex: number = -1): BarRendererBase {
        const owner = this.singleOwner();
        const firstSystem = this.renderer.layout!.systems[0];
        expect(owner.staff!.system).toBe(firstSystem);
        expect(owner.staff!.isFirstInSystem).toBe(true);
        expect(owner.lastBar.index).toBe(expectedBarIndex === -1 ? firstSystem.lastBarIndex : expectedBarIndex);

        this.expectSinglePath(owner);

        const glyph = owner.attribution!;
        const staff: RenderStaff = owner.staff!;
        const markTop = -glyph.y;
        expect(staff.topOverflow).toBeGreaterThanOrEqual(markTop);
        expect(staff.topOverflow).toBeGreaterThanOrEqual(staff.systemSkyline.upSky.maxHeight());
        expect(AttributionTestRun.markBottom(owner)).toBeGreaterThanOrEqual(
            owner.staffTopClearance + AttributionTestRun.gap(owner) - 0.01
        );
        return owner;
    }

    /** Expects the logo in exactly one path, in the partial holding the bar that carries it. */
    public expectSinglePath(owner: BarRendererBase): void {
        const marks = this.markPaths();
        expect(marks.size).toBe(1);
        for (const [id, paths] of marks) {
            expect(paths.length).toBe(1);
            const e = this.results.get(id)!;
            expect(e.firstMasterBarIndex).not.toBe(-1);
            expect(e.firstMasterBarIndex).toBeLessThanOrEqual(owner.bar.index);
            expect(e.lastMasterBarIndex).toBeGreaterThanOrEqual(owner.lastBar.index);
            expect(AttributionTestRun.minX(paths[0])).toBeGreaterThanOrEqual(0);
        }
    }

    /**
     * Expects exactly one attribution, below the last visible staff of the first system, at its first bar.
     */
    public expectSingleMarkBelow(): BarRendererBase {
        const owner = this.singleOwner();
        const firstSystem = this.renderer.layout!.systems[0];
        const staff: RenderStaff = owner.staff!;
        expect(staff.system).toBe(firstSystem);
        const visible = firstSystem.allStaves.filter(st => st.isVisible);
        expect(staff).toBe(visible[visible.length - 1]);
        expect(owner.index).toBe(0);
        expect(owner.attribution!.x).toBe(0);
        this.expectSinglePath(owner);
        expect(AttributionTestRun.markTopBelow(owner)).toBeGreaterThanOrEqual(
            owner.staffBottomClearance + AttributionTestRun.gap(owner) - 0.01
        );
        return owner;
    }

    /** The distance of the mark's top below the renderer height. */
    public static markTopBelow(owner: BarRendererBase): number {
        return owner.attribution!.y - owner.height;
    }

    /** The SVG path data of five staff-line rects filled through `path`. */
    public static encodeFill(path: ScrambledPath): string {
        const canvas = new CssFontSvgCanvas();
        canvas.settings = new Settings();
        canvas.beginRender(100, 100);
        for (let i = 0; i < 5; i++) {
            path.rect(10, 10 + i * 10, 80, 1);
        }
        path.fill(canvas);
        return canvas.endRender() as string;
    }

    public static markBottom(owner: BarRendererBase): number {
        const glyph = owner.attribution!;
        return -(glyph.y + glyph.height);
    }

    public static gap(owner: BarRendererBase): number {
        return owner.smuflMetrics.oneStaffSpace * 0.5;
    }

    public static coloredPaths(svg: string, color: string): string[] {
        const paths: string[] = [];
        const chunks = svg.split('<path d="');
        for (let i = 1; i < chunks.length; i++) {
            const chunk = chunks[i];
            const end = chunk.indexOf('"');
            if (chunk.substring(end).startsWith(`" fill="${color}"`)) {
                paths.push(chunk.substring(0, end));
            }
        }
        return paths;
    }

    public static minX(d: string): number {
        let minX = Number.MAX_SAFE_INTEGER;
        for (const token of d.split(' ')) {
            if (token.length < 2) {
                continue;
            }
            const values = token.substring(1).split(',');
            for (let i = 0; i < values.length; i += 2) {
                minX = Math.min(minX, Number.parseFloat(values[i]));
            }
        }
        return minX;
    }
}

function endAbove(settings: Settings): void {
    settings.display.attributionPosition = AttributionPosition.FirstSystemEnd;
    settings.display.attributionSide = AttributionSide.Above;
}

describe('AttributionTests', () => {
    // songs up to 10 bars are rendered without attribution
    const filler = ' | :4 r r r r'.repeat(10);
    const fourBars = `
        \\tempo 120
        .
        :4 C4 D4 E4 F4 | G4 A4 B4 C5 | C5 B4 A4 G4 | F4 E4 D4 C4 ${filler}
    `;

    async function render(
        tex: string,
        configure?: (settings: Settings, score: Score) => void,
        trackIndexes?: number[],
        settings?: Settings
    ): Promise<AttributionTestRun> {
        let runSettings = settings;
        if (!runSettings) {
            runSettings = new Settings();
            runSettings.core.engine = 'svg';
            runSettings.core.enableLazyLoading = false;
        }
        // this suite covers the mark at the end of the first system, above it (the 1.9 placement)
        endAbove(runSettings);
        const score = await VisualTestHelper.loadTex(tex, runSettings, configure);
        const run = new AttributionTestRun(runSettings);
        run.renderer.width = 700;
        run.renderer.renderScore(score, trackIndexes ?? score.tracks.map(t => t.index));
        return run;
    }

    it('end-of-first-system', async () => {
        const run = await render(fourBars, (s, _score) => {
            s.display.barsPerRow = 2;
        });
        expect(run.renderer.layout!.systems.length).toBeGreaterThan(1);
        const owner = run.expectSingleMark(1);
        expect(owner.isLastOfStaff).toBe(true);
    });

    it('no-separate-partial', async () => {
        const run = await render(fourBars);
        for (const [_, e] of run.results) {
            const svg = e.renderResult as string;
            expect(svg.includes('alphaTab')).toBe(false);
            expect(svg.includes('<text') && e.firstMasterBarIndex === -1 && e.y > 0).toBe(false);
        }
        run.expectSingleMark();
    });

    it('encoding-differs-per-fill', () => {
        // the same subpaths are emitted in another order, from other start points and with other segment splits
        const path = new ScrambledPath();
        expect(AttributionTestRun.encodeFill(path)).not.toBe(AttributionTestRun.encodeFill(path));
    });

    it('page-parchment-horizontal', async () => {
        for (const mode of [LayoutMode.Page, LayoutMode.Parchment, LayoutMode.Horizontal]) {
            const run = await render(fourBars, (s, _score) => {
                s.display.layoutMode = mode;
            });
            // horizontal: no system end, the first bar
            run.expectSingleMark(mode === LayoutMode.Horizontal ? 0 : -1);
        }
    });

    it('horizontal-first-bar-whatever-the-partials', async () => {
        const run = await render(fourBars, (s, _score) => {
            s.display.layoutMode = LayoutMode.Horizontal;
            s.display.barCountPerPartial = 2;
        });
        run.expectSingleMark(0);
        for (const [id, _] of run.markPaths()) {
            expect(run.results.get(id)!.firstMasterBarIndex).toBe(0);
        }
    });

    it('stave-profiles-and-notations', async () => {
        const staffKinds = ['score', 'tabs', 'slash', 'numbered', 'score tabs', 'tabs slash'];
        for (const kind of staffKinds) {
            const run = await render(`\\staff {${kind}} :4 3.3 5.2 7.1 0.6 | 3.3 5.2 7.1 0.6 ${filler}`);
            run.expectSingleMark();
        }

        const profiles = [StaveProfile.TabMixed, StaveProfile.ScoreTab];
        for (const profile of profiles) {
            const run = await render(
                `\\staff {score tabs} :4 3.3 5.2 7.1 0.6 | 3.3 5.2 7.1 0.6 ${filler}`,
                (s, _score) => {
                    s.display.staveProfile = profile;
                }
            );
            run.expectSingleMark();
        }
    });

    it('percussion', async () => {
        const run = await render(`
            \\instrument "percussion"
            \\articulation defaults
            .
            "Snare (hit)" "Snare (hit)" "Snare (hit)" "Snare (hit)" | "Snare (hit)" "Snare (hit)" "Snare (hit)" "Snare (hit)"
            ${filler}
        `);
        run.expectSingleMark();
    });

    it('multi-track-top-staff-only', async () => {
        const run = await render(`
            \\track "A"
            :4 C4 D4 E4 F4 | G4 A4 B4 C5 ${filler}
            \\track "B"
            :4 C3 D3 E3 F3 | G3 A3 B3 C4 ${filler}
        `);
        const owner = run.expectSingleMark();
        expect(owner.bar.staff.track.index).toBe(0);
    });

    it('hidden-empty-top-staff', async () => {
        const run = await render(
            `
            \\hideEmptyStaves
            \\hideEmptyStavesInFirstSystem
            \\track "A"
            :4 r r r r | C4 D4 E4 F4 ${filler}
            \\track "B"
            :4 C3 D3 E3 F3 | G3 A3 B3 C4 ${filler}
        `,
            (s, _score) => {
                s.display.barsPerRow = 1;
            }
        );
        const owner = run.expectSingleMark();
        expect(owner.bar.staff.track.index).toBe(1);
    });

    it('start-bar-and-bar-count', async () => {
        const run = await render(fourBars, (s, _score) => {
            s.display.startBar = 2;
            s.display.barCount = 2;
        });
        const owner = run.expectSingleMark();
        expect(owner.lastBar.index).toBe(2);
    });

    it('no-attribution-up-to-ten-bars', async () => {
        for (const barCount of [1, 10]) {
            const small = await render(`:4 C4 D4 E4 F4 ${' | :4 r r r r'.repeat(barCount - 1)}`);
            expect(small.renderer.score!.masterBars.length).toBe(barCount);
            expect(small.owners().length).toBe(0);
            expect(small.allMarkPaths().length).toBe(0);
        }
    });

    it('more-than-two-rendered-tracks', async () => {
        const threeTracks = `
            \\track "A"
            :4 C4 D4 E4 F4
            \\track "B"
            :4 C3 D3 E3 F3
            \\track "C"
            :4 C2 D2 E2 F2
        `;
        const two = await render(threeTracks, undefined, [0, 2]);
        expect(two.owners().length).toBe(0);
        expect(two.allMarkPaths().length).toBe(0);

        const three = await render(threeTracks);
        const owner = three.expectSingleMark();
        expect(owner.bar.staff.track.index).toBe(0);
    });

    it('song-length-not-displayed-range', async () => {
        const run = await render(fourBars, (s, _score) => {
            s.display.barCount = 1;
        });
        run.expectSingleMark(0);
    });

    it('multi-bar-rest-at-end', async () => {
        const run = await render(
            `
            \\track "A" { multiBarRest }
            :4 C4 D4 E4 F4 | r r r r | r r r r | r r r r ${filler}
        `,
            (s, _score) => {
                s.display.barsPerRow = 2;
            }
        );
        const owner = run.expectSingleMark();
        expect(owner.additionalMultiRestBars).toBeTruthy();
        expect(owner.bar.index).toBe(1);
    });

    it('multi-bar-rest-count-below-mark', async () => {
        const run = await render(
            'C4.1 | C4.1 | C4.1 | r.1 | r.1 | r.1 | r.1 | C4.1 | C4.1 | C4.1 | C4.1 | r.1 | r.1 | r.1 | C4.1',
            (s, score) => {
                s.display.layoutMode = LayoutMode.Page;
                score.stylesheet.multiTrackMultiBarRest = true;
                score.stylesheet.perTrackMultiBarRest = new Set<number>([0]);
            }
        );
        run.results.clear();
        run.renderer.width = 500;
        run.renderer.resizeRender();
        const owner = run.expectSingleMark();
        expect(owner.additionalMultiRestBars).toBeTruthy();
        // the count above the multi-bar rest is the only content above this bar (overflow is rounded up)
        expect(owner.contentTopOverflow).toBeGreaterThan(0);
        expect(AttributionTestRun.markBottom(owner)).toBeGreaterThanOrEqual(
            owner.contentTopOverflow - 1 + AttributionTestRun.gap(owner)
        );
    });

    it('gap-to-neighbouring-text', async () => {
        // the beat text ends right before the mark at the end of the first system
        const settings = new Settings();
        // skia engine and fonts of the visual references: text widths decide whether marks touch
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.display.barsPerRow = 2;
        const run = await render(
            `:4 C4 D4 E4 F4 | C4 D4 E4{txt "abcdefghijklmnopqr"} F4 ${filler}`,
            undefined,
            undefined,
            settings
        );
        const owner = run.singleOwner();

        const glyph = owner.attribution!;
        const gap = AttributionTestRun.gap(owner);
        const markLeft = owner.x + glyph.x;
        const markRight = markLeft + glyph.width;
        const markBottom = AttributionTestRun.markBottom(owner);
        let neighbours = 0;
        for (const r of owner.staff!.barRenderers) {
            for (const b of r.topEffects.bands) {
                const range: EffectBandXRange = { xStart: 0, xEnd: 0 };
                if (b.isEmpty || !b.computeLocalXRange(range)) {
                    continue;
                }
                const left = r.x + range.xStart;
                const right = r.x + range.xEnd;
                if (right <= markLeft - gap || left >= markRight + gap) {
                    continue;
                }
                neighbours++;
                const bandTop = b.placedMagnitude + b.height;
                expect(markBottom).toBeGreaterThanOrEqual(bandTop + gap - 0.01);
            }
        }
        expect(neighbours).toBe(1);
    });

    it('no-gap-to-lower-neighbour', () => {
        // the rest rule on a skyline of its own: content beside the mark only lifts it when it reaches higher than
        // the mark would rest anyway
        const gap = 4.5;
        const floor = 1;
        const sky = new Skyline(0, 1000, new SkylineScratch());
        // a stem top just left of the mark at [100, 150), lower than the mark's resting height
        sky.insert(97, 98, 3, 0);
        expect(RenderStaff.restBeside(sky, 100, 150, floor, gap)).toBe(floor + gap);
        // a higher neighbour within the gap lifts it to keep the gap
        sky.insert(151, 152, 8, 0);
        expect(RenderStaff.restBeside(sky, 100, 150, floor, gap)).toBe(8 + gap);
        // content further away than the gap does not
        const far = new Skyline(0, 1000, new SkylineScratch());
        far.insert(160, 161, 20, 0);
        expect(RenderStaff.restBeside(far, 100, 150, floor, gap)).toBe(floor + gap);
        // content under the mark lifts it
        far.insert(120, 130, 6, 0);
        expect(RenderStaff.restBeside(far, 100, 150, floor, gap)).toBe(6 + gap);
    });

    it('repeat-count-below-mark', async () => {
        const run = await render(`:4 C4 D4 E4 F4 | \\ro \\rc 3 G4 A4 B4 C5 ${filler}`, (s, _score) => {
            s.display.barsPerRow = 2;
        });
        const owner = run.expectSingleMark();
        const repeatCountTop = owner.postBeatLocalSkyline.upSky.maxHeight();
        expect(repeatCountTop).toBeGreaterThan(0);
        expect(AttributionTestRun.markBottom(owner)).toBeGreaterThanOrEqual(
            repeatCountTop + AttributionTestRun.gap(owner) - 0.01
        );
    });

    it('rests-above-effect-bands', async () => {
        // the jump text spans the whole bar, so it lies under the attribution
        const run = await render(`:4 C4 D4 E4 F4 | \\jump DaCapoAlFine G4 A4 B4 C5 ${filler}`, (s, _score) => {
            s.display.barsPerRow = 2;
        });
        const owner = run.expectSingleMark();
        let bandTop = 0;
        for (const b of owner.topEffects.bands) {
            if (!b.isEmpty) {
                bandTop = Math.max(bandTop, b.placedMagnitude + b.height);
            }
        }
        expect(bandTop).toBeGreaterThan(0);
        expect(AttributionTestRun.markBottom(owner)).toBeCloseTo(bandTop + AttributionTestRun.gap(owner), 5);
    });

    it('rests-in-free-space-below-effect', async () => {
        // the alternate ending bracket over the whole bar is lifted by the C6 on beat 1; under it, at the end of the
        // bar, the attribution fits between the notes inside the staff and the bracket
        const run = await render(`:4 C4 D4 E4 F4 | \\ae 1 C6 E4 E4 E4 ${filler}`, (s, _score) => {
            s.display.barsPerRow = 2;
        });
        const owner = run.expectSingleMark();
        const gap = AttributionTestRun.gap(owner);
        let ending: EffectBand | null = null;
        for (const b of owner.topEffects.bands) {
            if (!b.isEmpty && b.info.sizingMode === EffectBarGlyphSizing.FullBar) {
                ending = b;
            }
        }
        expect(ending).toBeTruthy();
        const markBottom = AttributionTestRun.markBottom(owner);
        // only the tip of the bar line (the staff line thickness) is under it
        expect(markBottom).toBeCloseTo(owner.smuflMetrics.staffLineThickness + gap, 5);
        expect(markBottom + owner.attribution!.height + gap).toBeLessThanOrEqual(ending!.placedMagnitude + 0.01);
    });

    it('no-extra-height-below-higher-content', async () => {
        // the tempo at the bar start reaches higher than the attribution needs at the bar end
        const tex = `:4 C4 D4 E4 F4 | \\tempo 90 C6 D6 E6 F6 | G4 A4 B4 C5 ${filler}`;
        const threePerRow = (s: Settings, _score: Score) => {
            s.display.barsPerRow = 3;
        };
        const run = await render(tex, threePerRow);
        const owner = run.expectSingleMark();
        const staff = owner.staff!;
        let contentTop = 0;
        for (const r of staff.barRenderers) {
            contentTop = Math.max(contentTop, r.topOverflow);
        }
        expect(-owner.attribution!.y).toBeLessThan(contentTop);
        expect(staff.topOverflow).toBe(contentTop);
    });

    it('notation-unaffected', async () => {
        // the same first system once in a 10 bar song (no attribution) and once in an 11 bar song
        const music = ':4 C4 D4 E4 F4 | \\jump DaCapoAlFine \\tempo 90 \\ro \\rc 3 C6 D6 E6 F6';
        const twoPerRow = (s: Settings, _score: Score) => {
            s.display.barsPerRow = 2;
        };
        const without = await render(`${music}${' | :4 r r r r'.repeat(8)}`, twoPerRow);
        const withMark = await render(`${music}${' | :4 r r r r'.repeat(9)}`, twoPerRow);
        expect(without.owners().length).toBe(0);
        withMark.expectSingleMark();

        const a = without.renderer.layout!.systems[0].allStaves[0];
        const b = withMark.renderer.layout!.systems[0].allStaves[0];
        expect(b.barRenderers.length).toBe(a.barRenderers.length);
        for (let i = 0; i < a.barRenderers.length; i++) {
            const ra = a.barRenderers[i];
            const rb = b.barRenderers[i];
            expect(rb.x).toBe(ra.x);
            expect(rb.width).toBe(ra.width);
            expect(rb.contentTopOverflow).toBe(ra.contentTopOverflow);
            expect(rb.topEffects.height).toBe(ra.topEffects.height);
            expect(rb.topEffects.bands.length).toBe(ra.topEffects.bands.length);
            for (let k = 0; k < ra.topEffects.bands.length; k++) {
                expect(rb.topEffects.bands[k].placedMagnitude).toBe(ra.topEffects.bands[k].placedMagnitude);
            }
        }
        expect(b.topOverflow).toBeGreaterThanOrEqual(a.topOverflow);
    });

    it('narrow-last-bar', async () => {
        const run = await render(`:4 C4 D4 E4 F4 ${filler}`, (s, score) => {
            s.display.layoutMode = LayoutMode.Parchment;
            score.defaultSystemsLayout = 2;
            score.masterBars[0].displayScale = 25;
            score.tracks[0].staves[0].bars[0].displayScale = 25;
        });
        const owner = run.expectSingleMark();
        expect(owner.attribution!.width).toBeGreaterThan(owner.width);
        expect(owner.attribution!.x).toBeLessThan(0);
    });

    it('partial-update', async () => {
        const run = await render(fourBars, (s, _score) => {
            s.core.enableLazyLoading = true;
            s.display.barsPerRow = 1;
        });
        run.renderAllLazy();
        run.expectSingleMark(0);

        for (const changed of [2, 0]) {
            run.layouts.splice(0, run.layouts.length);
            run.results.clear();
            const hints = new AttributionRenderHints();
            hints.firstChangedMasterBar = changed;
            run.renderer.render(hints);
            expect(run.renderer.layout!.systems.length).toBe(14);
            run.renderAllLazy();
            run.expectSingleMark(0);
        }
    });

    it('resize', async () => {
        const run = await render(fourBars);
        const initialHeight = run.renderer.layout!.height;
        for (const width of [300, 500, 700]) {
            run.results.clear();
            run.renderer.width = width;
            run.renderer.resizeRender();
            run.expectSingleMark();
        }
        expect(run.renderer.layout!.height).toBe(initialHeight);
    });
});

describe('AttributionPlacementTests', () => {
    const filler = ' | :4 r r r r'.repeat(10);
    const fourBars = `:4 C4 D4 E4 F4 | G4 A4 B4 C5 | C5 B4 A4 G4 | F4 E4 D4 C4 ${filler}`;
    const bareTab = ' | :8 0.3 2.3 0.2 2.2 0.3 2.3 0.2 2.2'.repeat(12).substring(3);

    async function render(
        tex: string,
        configure?: (settings: Settings, score: Score) => void,
        trackIndexes?: number[],
        defaults: boolean = false
    ): Promise<AttributionTestRun> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        if (!defaults) {
            // this suite covers the mark at the first bar, below the system, unless a test says otherwise
            settings.display.attributionPosition = AttributionPosition.FirstBar;
            settings.display.attributionSide = AttributionSide.Below;
        }
        const score = await VisualTestHelper.loadTex(tex, settings, configure);
        const run = new AttributionTestRun(settings);
        run.renderer.width = 700;
        run.renderer.renderScore(score, trackIndexes ?? score.tracks.map(t => t.index));
        return run;
    }

    /** Tab only, nothing outside the staff: no bar numbers, no dynamics. */
    function bare(s: Settings): void {
        s.display.staveProfile = StaveProfile.Tab;
        s.notation.elements.set(NotationElement.BarNumber, false);
        s.notation.elements.set(NotationElement.EffectDynamics, false);
    }

    it('defaults-first-system-end-automatic', async () => {
        // the tempo mark reserves room above the whole first system: the mark stays above at its end
        const run = await render(
            `\\tempo 120 . ${fourBars}`,
            (s, _score) => {
                s.display.barsPerRow = 2;
            },
            undefined,
            true
        );
        expect(run.settings.display.attributionPosition).toBe(AttributionPosition.FirstSystemEnd);
        expect(run.settings.display.attributionSide).toBe(AttributionSide.Automatic);
        const owner = run.singleOwner();
        expect(owner.index).toBe(1);
        expect(owner.attribution!.y).toBeLessThan(0);
        expect(owner.staff!.isFirstInSystem).toBe(true);
    });

    it('first-bar-below', async () => {
        const run = await render(fourBars);
        run.expectSingleMarkBelow();
    });

    it('below-lowest-staff', async () => {
        const run = await render(`
            \\track "A"
            :4 C4 D4 E4 F4 | G4 A4 B4 C5 ${filler}
            \\track "B"
            :4 C3 D3 E3 F3 | G3 A3 B3 C4 ${filler}
        `);
        const owner = run.expectSingleMarkBelow();
        expect(owner.bar.staff.track.index).toBe(1);
    });

    it('first-bar-in-every-layout', async () => {
        for (const mode of [LayoutMode.Page, LayoutMode.Parchment, LayoutMode.Horizontal]) {
            const run = await render(fourBars, (s, _score) => {
                s.display.layoutMode = mode;
            });
            run.expectSingleMarkBelow();
        }
    });

    it('first-system-end-in-horizontal-is-first-bar', async () => {
        const run = await render(fourBars, (s, _score) => {
            s.display.layoutMode = LayoutMode.Horizontal;
            s.display.attributionPosition = AttributionPosition.FirstSystemEnd;
            s.display.barCountPerPartial = 3;
        });
        run.expectSingleMarkBelow();
    });

    it('first-system-end-below', async () => {
        const run = await render(fourBars, (s, _score) => {
            s.display.attributionPosition = AttributionPosition.FirstSystemEnd;
            s.display.barsPerRow = 2;
        });
        const owner = run.singleOwner();
        expect(owner.index).toBe(1);
        expect(owner.x + owner.attribution!.x + owner.attribution!.width).toBeCloseTo(owner.x + owner.width, 5);
        expect(AttributionTestRun.markTopBelow(owner)).toBeGreaterThan(0);
    });

    it('automatic-end-flips-below-high-notes', async () => {
        // the last bar of the first system reaches high, below it there is the room of the dynamics
        const run = await render(
            `:4 C4{dy f} D4 E4 F4 | :16 C6 D6 E6 F6 G6 A6 B6 C7 C7 C7 C7 C7 C7 C7 C7 C7 ${filler}`,
            (s, _score) => {
                s.display.attributionPosition = AttributionPosition.FirstSystemEnd;
                s.display.attributionSide = AttributionSide.Automatic;
                s.display.barsPerRow = 2;
            }
        );
        const owner = run.singleOwner();
        expect(owner.index).toBe(1);
        expect(AttributionTestRun.markTopBelow(owner)).toBeGreaterThan(0);
    });

    it('automatic-end-stays-above-with-room', async () => {
        // the tempo mark reserves height above the whole first system
        const run = await render(`\\tempo 120 . ${fourBars}`, (s, _score) => {
            s.display.attributionPosition = AttributionPosition.FirstSystemEnd;
            s.display.attributionSide = AttributionSide.Automatic;
            s.display.barsPerRow = 2;
        });
        const owner = run.singleOwner();
        expect(owner.attribution!.y).toBeLessThan(0);
        expect(owner.staff!.isFirstInSystem).toBe(true);
    });

    it('automatic-first-bar-flips-above', async () => {
        // tab with nothing below the staff but the fret numbers; the bend in bar 2 reserves height above
        const run = await render(`:4 3.3 5.2 7.1 0.6 | 5.3{b (0 4)} 5.2 7.1 0.6 ${filler}`, (s, _score) => {
            bare(s);
            s.notation.elements.set(NotationElement.BarNumber, true);
            s.display.attributionSide = AttributionSide.Automatic;
            // without padding below the system, only the fret numbers reserve height there
            s.display.systemPaddingBottom = 0;
        });
        const owner = run.singleOwner();
        expect(owner.index).toBe(0);
        expect(owner.attribution!.y).toBeLessThan(0);
    });

    it('automatic-first-bar-neither-side-stays-below', async () => {
        const run = await render(bareTab, (s, _score) => {
            s.display.attributionSide = AttributionSide.Automatic;
            bare(s);
        });
        run.expectSingleMarkBelow();
    });

    /** The end of the first system with the given side, two bars per system. */
    function atEnd(s: Settings, side: AttributionSide): void {
        s.display.attributionPosition = AttributionPosition.FirstSystemEnd;
        s.display.attributionSide = side;
        s.display.barsPerRow = 2;
    }

    it('automatic-end-stays-above-within-tolerance', async () => {
        // the low notes of bar 1 reserve room below the whole system; above, the mark needs a little more than
        // the bar number reserves
        const tex = `:4 A2 A2 A2 A2 | :1 r ${filler}`;
        const below = await render(tex, (s, _score) => {
            atEnd(s, AttributionSide.Below);
        });
        expect(AttributionTestRun.markTopBelow(below.singleOwner())).toBeGreaterThan(0);
        expect(below.renderer.layout!.systems[0].attributionHeight).toBe(0);

        const run = await render(tex, (s, _score) => {
            atEnd(s, AttributionSide.Automatic);
        });
        const owner = run.singleOwner();
        expect(owner.attribution!.y).toBeLessThan(0);
        const added = run.renderer.layout!.systems[0].attributionHeight;
        expect(added).toBeGreaterThan(0);
        expect(added).toBeLessThanOrEqual(owner.smuflMetrics.oneStaffSpace);
    });

    it('automatic-end-stays-above-when-below-adds-height', async () => {
        // bare tab reserves nothing on either side: the mark stays on the natural side and adds height there
        const run = await render(bareTab, (s, _score) => {
            bare(s);
            atEnd(s, AttributionSide.Automatic);
        });
        const owner = run.singleOwner();
        expect(owner.attribution!.y).toBeLessThan(0);
        expect(run.renderer.layout!.systems[0].attributionHeight).toBeGreaterThan(owner.smuflMetrics.oneStaffSpace);
    });

    it('automatic-end-multi-staff-stays-above', async () => {
        // high notes at the end of the top staff, free room below the lowest staff: there the mark would sit
        // between the first and the second system
        const tex = `
            \\track "A"
            :4 C4 D4 E4 F4 | :16 C6 D6 E6 F6 G6 A6 B6 C7 C7 C7 C7 C7 C7 C7 C7 C7 ${filler}
            \\track "B"
            :4 A2 A2 A2 A2 | :1 r ${filler}
        `;
        const below = await render(tex, (s, _score) => {
            atEnd(s, AttributionSide.Below);
        });
        const belowOwner = below.singleOwner();
        expect(belowOwner.bar.staff.track.index).toBe(1);
        expect(AttributionTestRun.markTopBelow(belowOwner)).toBeGreaterThan(0);
        expect(below.renderer.layout!.systems[0].attributionHeight).toBe(0);

        const run = await render(tex, (s, _score) => {
            atEnd(s, AttributionSide.Automatic);
        });
        const owner = run.singleOwner();
        expect(owner.staff!.isFirstInSystem).toBe(true);
        expect(owner.attribution!.y).toBeLessThan(0);
        expect(run.renderer.layout!.systems[0].attributionHeight).toBeGreaterThan(owner.smuflMetrics.oneStaffSpace);
    });

    it('automatic-end-above-beside-bar-start-directions', async () => {
        // the segno of the last bar and the text in it leave the end of the bar free
        const run = await render(`:4 C4 D4 E4 F4 | \\jump Segno C4 C4 C4{txt "words"} C4 ${filler}`, (s, _score) => {
            atEnd(s, AttributionSide.Automatic);
        });
        const owner = run.singleOwner();
        expect(owner.index).toBe(1);
        expect(owner.attribution!.y).toBeLessThan(0);
        expect(run.renderer.layout!.systems[0].attributionHeight).toBe(0);
    });

    const twoTracks = `
        \\track "A"
        :4 C4 D4 E4 F4 | G4 A4 B4 C5 ${filler}
        \\track "B"
        :4 C4 D4 E4 F4 | G4 A4 B4 C5 ${filler}
    `;

    it('automatic-first-bar-multi-staff-above', async () => {
        // more systems follow: below the lowest staff the mark would sit between two systems
        const run = await render(twoTracks, (s, _score) => {
            s.display.attributionSide = AttributionSide.Automatic;
            s.display.barsPerRow = 2;
        });
        expect(run.renderer.layout!.systems.length).toBeGreaterThan(1);
        const owner = run.singleOwner();
        expect(owner.index).toBe(0);
        expect(owner.staff!.isFirstInSystem).toBe(true);
        expect(owner.attribution!.y).toBeLessThan(0);
    });

    it('automatic-first-bar-horizontal-multi-staff-below', async () => {
        // the horizontal layout has a single system: below its lowest staff is the end of the score
        const run = await render(twoTracks, (s, _score) => {
            s.display.attributionSide = AttributionSide.Automatic;
            s.display.layoutMode = LayoutMode.Horizontal;
        });
        expect(run.expectSingleMarkBelow().bar.staff.track.index).toBe(1);
    });

    it('added-height-taken-from-page-margin', async () => {
        // bare tab reserves nothing below the staff: the mark adds height to the first system, which the layout
        // takes from the bottom page margin. The same score without attribution (10 bars) has the same height.
        const oneSystem = (s: Settings, _score: Score) => {
            bare(s);
            s.display.barsPerRow = 12;
        };
        const tab = ' | :8 0.3 2.3 0.2 2.2 0.3 2.3 0.2 2.2';
        const withMark = await render(tab.repeat(11).substring(3), oneSystem);
        const without = await render(tab.repeat(10).substring(3), oneSystem);
        withMark.expectSingleMarkBelow();
        expect(without.owners().length).toBe(0);

        const systemWith = withMark.renderer.layout!.systems[0];
        const systemWithout = without.renderer.layout!.systems[0];
        expect(systemWith.attributionHeight).toBeGreaterThan(0);
        expect(systemWithout.attributionHeight).toBe(0);
        expect(systemWith.height).toBe(systemWithout.height + systemWith.attributionHeight);
        expect(withMark.renderer.layout!.height).toBe(without.renderer.layout!.height);
    });

    it('no-added-height-when-room', async () => {
        // the dynamics reserve height below the staff
        const run = await render(fourBars.replace('C4', 'C4{dy f}'));
        run.expectSingleMarkBelow();
        expect(run.renderer.layout!.systems[0].attributionHeight).toBe(0);
    });

    it('settings-from-json', () => {
        const settings = new Settings();
        const display = new Map<string, unknown>();
        display.set('attributionPosition', 'firstSystemEnd');
        display.set('attributionSide', 'above');
        display.set('attributionLabel', 'rendered by');
        const raw = new Map<string, unknown>();
        raw.set('display', display);
        SettingsSerializer.fromJson(settings, raw);
        expect(settings.display.attributionPosition).toBe(AttributionPosition.FirstSystemEnd);
        expect(settings.display.attributionSide).toBe(AttributionSide.Above);
        expect(settings.display.attributionLabel).toBe('rendered by');
    });

    it('label-painted-apart-from-logo', async () => {
        const run = await render(fourBars, (s, _score) => {
            s.display.attributionLabel = 'rendered by';
        });
        const owner = run.expectSingleMarkBelow();
        expect(owner.attribution!.hasLabel).toBe(true);
        const color = run.markColor;
        let labels = 0;
        for (const [_, e] of run.results) {
            const svg = e.renderResult as string;
            const at = svg.indexOf('>rendered by</text>');
            if (at < 0) {
                continue;
            }
            labels++;
            const start = svg.substring(0, at).lastIndexOf('<text');
            const tag = svg.substring(start, at + 1);
            expect(tag.includes('class=')).toBe(false);
            expect(tag.includes('id=')).toBe(false);
            // neither neighbour of the label is the path holding the logo
            const before = svg.substring(0, start);
            const previous = before.substring(before.lastIndexOf('<'));
            const after = svg.substring(at + '>rendered by</text>'.length);
            const next = after.substring(0, after.indexOf('>') + 1);
            expect(previous.startsWith('<path') && previous.includes(`fill="${color}"`)).toBe(false);
            expect(next.startsWith('<path') && next.includes(`fill="${color}"`)).toBe(false);
            expect(previous.startsWith('<g')).toBe(false);
        }
        expect(labels).toBe(1);
        // the logo path carries nothing but its geometry and colour
        for (const [_, e] of run.results) {
            const svg = e.renderResult as string;
            const chunks = svg.split('<path d="');
            for (let i = 1; i < chunks.length; i++) {
                const tagEnd = chunks[i].indexOf('/>');
                const tail = chunks[i].substring(chunks[i].indexOf('"'), tagEnd);
                if (tail.startsWith(`" fill="${color}"`)) {
                    expect(tail).toBe(`" fill="${color}" style="stroke: none"`);
                }
            }
        }
    });

    it('label-own-line', async () => {
        const inline = await render(fourBars, (s, _score) => {
            s.display.attributionLabel = 'rendered by';
        });
        const ownLine = await render(fourBars, (s, _score) => {
            s.display.attributionLabel = 'rendered by\n';
        });
        const a = inline.expectSingleMarkBelow().attribution!;
        const b = ownLine.expectSingleMarkBelow().attribution!;
        expect(b.width).toBeLessThan(a.width);
        expect(b.height).toBeGreaterThan(a.height);
    });

    it('label-font-scales-logo', async () => {
        const widths: number[] = [];
        for (const size of [6, 11, 22]) {
            const run = await render(fourBars, (s, _score) => {
                s.display.attributionLabel = 'a';
                const font = s.display.resources.elementFonts.get(NotationElement.BarNumber)!;
                s.display.resources.elementFonts.set(NotationElement.BarNumber, font.withSize(size));
            });
            widths.push(run.expectSingleMarkBelow().attribution!.width);
        }
        const plain = (await render(fourBars)).expectSingleMarkBelow().attribution!.width;
        // a smaller font never shrinks the logo, a larger one enlarges it
        expect(widths[0]).toBeGreaterThan(plain);
        expect(widths[1]).toBeGreaterThan(widths[0]);
        expect(widths[2]).toBeGreaterThan(widths[1] * 1.5);
    });
});

describe('AttributionLabelTests', () => {
    function clean(value: string): string {
        return AttributionGlyph.sanitizeLabel(value);
    }

    it('plain', () => {
        expect(clean('rendered by')).toBe('rendered by');
        expect(clean('')).toBe('');
    });

    it('whitespace-collapses-and-trims', () => {
        expect(clean('  rendered \t\u00a0 by   ')).toBe('rendered by');
        expect(clean(`rendered by${' '.repeat(500)}`)).toBe('rendered by');
    });

    it('trailing-line-break-kept', () => {
        expect(clean('rendered by\n')).toBe('rendered by\n');
        expect(clean('rendered by \r\n  ')).toBe('rendered by\n');
        expect(clean('\n')).toBe('');
        expect(clean('  \n  ')).toBe('');
    });

    it('inner-line-breaks-become-spaces', () => {
        expect(clean('rendered\nby')).toBe('rendered by');
        expect(clean('a\n\n\nb\n')).toBe('a b\n');
        // built from char codes: C# reads these two characters as line breaks inside a string literal
        expect(clean(`a${String.fromCharCode(0x2028)}b${String.fromCharCode(0x2029)}c`)).toBe('abc');
    });

    it('control-and-direction-characters-removed', () => {
        expect(clean('ren\u0000de\u001bred\u007f by')).toBe('rendered by');
        expect(clean('\u202erendered by\u202c')).toBe('rendered by');
        expect(clean('\u2066a\u2069\u200e\u200fb\u061c\ufeff')).toBe('ab');
    });

    it('joiners-kept', () => {
        expect(clean('a\u200db\u200cc')).toBe('a\u200db\u200cc');
    });

    it('cut-to-maximum-length', () => {
        const long = 'x'.repeat(100);
        const result = clean(long);
        expect(result.length).toBe(AttributionGlyph.maxLabelLength);
        expect(result.endsWith('\u2026')).toBe(true);
        expect(clean('x'.repeat(AttributionGlyph.maxLabelLength))).toBe('x'.repeat(AttributionGlyph.maxLabelLength));
        expect(clean(`${long}\n`).endsWith('\u2026\n')).toBe(true);
    });

    it('cut-keeps-surrogate-pairs-whole', () => {
        // a musical symbol (U+1D11E) is a surrogate pair; the cut must not split it
        const clef = '\ud834\udd1e';
        const result = clean(`${'x'.repeat(AttributionGlyph.maxLabelLength - 2)}${clef}${clef}`);
        const beforeEllipsis = result.charCodeAt(result.length - 2);
        expect(beforeEllipsis >= 0xd800 && beforeEllipsis <= 0xdbff).toBe(false);
        expect(result.endsWith('\u2026')).toBe(true);
    });
});
