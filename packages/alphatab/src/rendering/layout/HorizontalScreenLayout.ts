import { Logger } from '@coderline/alphatab/Logger';
import type { MasterBar } from '@coderline/alphatab/model/MasterBar';
import type { Score } from '@coderline/alphatab/model/Score';
import { TextAlign } from '@coderline/alphatab/platform/ICanvas';
import type { RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import { ScoreLayout } from '@coderline/alphatab/rendering/layout/ScoreLayout';
import { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import type { MasterBarsRenderers } from '@coderline/alphatab/rendering/staves/MasterBarsRenderers';
import type { StaffSystem } from '@coderline/alphatab/rendering/staves/StaffSystem';

/**
 * @internal
 */
export class HorizontalScreenLayoutPartialInfo {
    public width: number = 0;
    public masterBars: MasterBar[] = [];
    public results: MasterBarsRenderers[] = [];
}

/**
 * This layout arranges the bars all horizontally
 * @internal
 */
export class HorizontalScreenLayout extends ScoreLayout {
    private _system: StaffSystem | null = null;
    private _systems: StaffSystem[] = [];

    public override get systems(): StaffSystem[] {
        return this._systems;
    }

    protected override get systemsHaveEnds(): boolean {
        return false;
    }

    public get name(): string {
        return 'HorizontalScreen';
    }

    public override get sharesMinDurationAcrossBars(): boolean {
        return false;
    }

    public get firstBarX(): number {
        let x = this.pagePadding![0];
        if (this._system) {
            x += this._system.accoladeWidth;
        }
        return x;
    }

    public doResize(): void {
        // not supported
    }

    public override doUpdateForBars(_renderHints: RenderHints): boolean {
        // not supported yet, modifications likely cause anyhow full updates
        // as we do not optimize effect bands yet. with effect bands being more
        // isolated in bars we could try updating dynamically
        return false;
    }

    protected doLayoutAndRender(renderHints: RenderHints | undefined): void {
        const score: Score = this.renderer.score!;

        let startIndex: number = this.renderer.settings.display.startBar;
        startIndex--; // map to array index

        startIndex = Math.min(score.masterBars.length - 1, Math.max(0, startIndex));
        let currentBarIndex: number = startIndex;
        let endBarIndex: number = this.renderer.settings.display.barCount;
        if (endBarIndex <= 0) {
            endBarIndex = score.masterBars.length;
        }
        endBarIndex = startIndex + endBarIndex - 1; // map count to array index

        endBarIndex = Math.min(score.masterBars.length - 1, Math.max(0, endBarIndex));
        this._system = this.createEmptyStaffSystem(0);
        this._systems.splice(0, this._systems.length);
        if (this._system.allStaves.length > 0) {
            this._systems.push(this._system);
        } else {
            // no visible staff: no bars to lay out
            endBarIndex = -1;
        }
        // Each bar in horizontal layout is sized independently (by bar.displayWidth or the bar's
        // intrinsic width), so there is no shared staff width to distribute across bars. Keep each
        // bar's spring constants referenced against its own local minimum-duration so rendering
        // matches the historical per-bar behaviour.
        this._system.isLast = true;
        this._system.x = this.pagePadding![0];
        this._system.y = this.pagePadding![1];
        const countPerPartial: number = this.renderer.settings.display.barCountPerPartial;
        const partials: HorizontalScreenLayoutPartialInfo[] = [];
        const results: MasterBarsRenderers[] = [];
        // the last bar a curve reaches; slurs starting before the rendered bars hang from the first one
        let curveReach = -1;
        while (currentBarIndex <= endBarIndex) {
            const multiBarRestInfo = this.multiBarRestInfo;
            const additionalMultiBarsRestBarIndices: number[] | null =
                multiBarRestInfo !== null && multiBarRestInfo.has(currentBarIndex)
                    ? multiBarRestInfo.get(currentBarIndex)!
                    : null;

            const result = this._system.addBars(
                this.renderer.tracks!,
                currentBarIndex,
                additionalMultiBarsRestBarIndices
            );
            results.push(result);
            for (const renderer of result.renderers) {
                curveReach = Math.max(curveReach, renderer.hangingSlurReach);
            }
            currentBarIndex = result.lastMasterBarIndex + 1;
        }

        // a partial ends only where no linked effect and no curve continues into the next bar
        let currentPartial: HorizontalScreenLayoutPartialInfo = new HorizontalScreenLayoutPartialInfo();
        for (const result of results) {
            if (
                currentPartial.masterBars.length >= countPerPartial &&
                !result.isLinkedToPrevious &&
                result.masterBar.index > curveReach
            ) {
                currentPartial = this._completePartial(partials, currentPartial);
            }

            currentPartial.results.push(result);
            currentPartial.masterBars.push(result.masterBar);
            for (const renderer of result.renderers) {
                curveReach = Math.max(curveReach, renderer.curveReach);
            }
        }

        // don't miss the last partial if not empty
        if (currentPartial.masterBars.length > 0) {
            this._completePartial(partials, currentPartial);
        }

        // as in the page layouts, the bars are scaled once the system holds all of them
        this._system.resetAllStavesOverflows();
        for (const partial of partials) {
            for (const result of partial.results) {
                this._scaleBars(result);
                partial.width += result.width;
            }
        }
        if (partials.length > 0) {
            this._finalizeStaffSystem();
        }

        this.height = Math.floor(this._system.y + this._system.height);
        this.width =
            (this._system.x + this._system.width + this.pagePadding![2]) * this.renderer.settings.display.scale;
        currentBarIndex = 0;

        // before any partial is registered: without lazy loading, registering a partial paints it, and painting
        // changes glyph sizes that the bounds read
        if (partials.length > 0) {
            this._system.buildBoundingsLookup(0, 0);
        }

        let x = 0;
        for (let i = 0; i < partials.length; i++) {
            const partial: HorizontalScreenLayoutPartialInfo = partials[i];

            const e = new RenderFinishedEventArgs();
            e.reuseViewport = renderHints?.reuseViewport ?? false;
            e.x = x;
            e.y = 0;
            e.totalWidth = this.scaledWidth;
            e.totalHeight = this.height;
            e.width = partial.width;
            e.height = this.height;
            e.firstMasterBarIndex = partial.masterBars[0].index;
            e.lastMasterBarIndex = partial.results[partial.results.length - 1].lastMasterBarIndex;

            x += partial.width;

            // pull to local scope for lambda
            const partialBarIndex = currentBarIndex;
            const partialIndex = i;
            this.registerPartial(e, canvas => {
                let renderX: number = partial.results[0].renderers[0].x + this._system!.accoladeWidth;
                if (partialIndex === 0) {
                    renderX -= this._system!.x + this._system!.accoladeWidth;
                }

                canvas.color = this.renderer.settings.display.resources.mainGlyphColor;
                canvas.textAlign = TextAlign.Left;
                Logger.trace(
                    this.name,
                    `Rendering partial from bar ${partial.masterBars[0].index} to ${partial.masterBars[partial.masterBars.length - 1].index}`
                );
                this._system!.paintPartial(
                    -renderX,
                    this._system!.y,
                    canvas,
                    partialBarIndex,
                    partial.masterBars.length
                );
            });

            currentBarIndex += partial.masterBars.length;
        }

        this.height = this.layoutAndRenderBottomScoreInfo(this.height);

        this.height += this.pagePaddingBottomBesideAttribution;

        this.height *= this.renderer.settings.display.scale;
    }

    private _scaleBars(result: MasterBarsRenderers) {
        result.width = 0;
        this._system!.width -= result.width;
        for (const r of result.renderers) {
            const barDisplayWidth =
                r.staff!.system.staves.length > 1 ? r.bar.masterBar.displayWidth : r.bar.displayWidth;
            // Fall back to natural width so `scaleToWidth` still runs.
            r.scaleToWidth(barDisplayWidth > 0 ? barDisplayWidth : r.width);
            const w = r.x + r.width;
            if (w > result.width) {
                result.width = w;
            }
        }
        this._system!.width += result.width;
    }

    private _completePartial(
        partials: HorizontalScreenLayoutPartialInfo[],
        currentPartial: HorizontalScreenLayoutPartialInfo
    ) {
        if (partials.length === 0) {
            // respect accolade and on first partial
            currentPartial.width += this._system!.accoladeWidth + this.pagePadding![0];
        }

        partials.push(currentPartial);
        Logger.trace(
            this.name,
            `Finished partial from bar ${currentPartial.masterBars[0].index} to ${currentPartial.masterBars[currentPartial.masterBars.length - 1].index}`
        );

        // start new partial
        return new HorizontalScreenLayoutPartialInfo();
    }

    private _finalizeStaffSystem() {
        this._alignRenderers();
        this._system!.finalizeSystem();
    }

    private _alignRenderers(): void {
        this.width = 0;
        const system = this._system!;
        // `_scaleBars` already ran. A resize never lays this layout out again, so every render has a fresh
        // StaffSystem and no shared layout data needs a reset.
        for (const s of system.allStaves) {
            let w = 0;
            for (const renderer of s.barRenderers) {
                renderer.x = w;
                w += renderer.width;
            }

            if (w > this.width) {
                system.width = w;
            }
        }
        system.width += system.accoladeWidth;
    }
}
