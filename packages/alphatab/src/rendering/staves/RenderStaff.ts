import { AttributionSide } from '@coderline/alphatab/DisplaySettings';
import type { Bar } from '@coderline/alphatab/model/Bar';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { LyricsPlacement } from '@coderline/alphatab/model/RenderStylesheet';
import type { Staff } from '@coderline/alphatab/model/Staff';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { Profiler } from '@coderline/alphatab/profiling/Profiler';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import {
    type BarRendererFactory,
    type EffectBandInfo,
    EffectBandMode
} from '@coderline/alphatab/rendering/BarRendererFactory';
import type { Bow } from '@coderline/alphatab/rendering/bows/Bow';
import { ActiveEffectBand } from '@coderline/alphatab/rendering/EffectBandContainer';
import type { EffectSystemPlacement } from '@coderline/alphatab/rendering/EffectSystemPlacement';
import {
    sharedLyricsAboveEffectInfo,
    sharedLyricsBelowEffectInfo
} from '@coderline/alphatab/rendering/effects/LyricsEffectInfo';
import type { AttributionGlyph } from '@coderline/alphatab/rendering/glyphs/AttributionGlyph';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import { BarLocalSkyline } from '@coderline/alphatab/rendering/skyline/BarLocalSkyline';
import type { Skyline } from '@coderline/alphatab/rendering/skyline/Skyline';
import { StaffSystemSkyline } from '@coderline/alphatab/rendering/skyline/StaffSystemSkyline';
import type { BarLayoutingInfo } from '@coderline/alphatab/rendering/staves/BarLayoutingInfo';
import {
    type IStaffDisplayContext,
    StaffDisplayResolver
} from '@coderline/alphatab/rendering/staves/StaffDisplayResolver';
import type { StaffSystem } from '@coderline/alphatab/rendering/staves/StaffSystem';
import type { StaffTrackGroup } from '@coderline/alphatab/rendering/staves/StaffTrackGroup';

/**
 * A Staff represents a single line within a StaffSystem.
 * It stores BarRenderer instances created from a given factory.
 * @internal
 */
export class RenderStaff implements IStaffDisplayContext {
    private _factory: BarRendererFactory;
    private _sharedLayoutData: Map<string, unknown> = new Map();

    public staffTrackGroup!: StaffTrackGroup;
    public system!: StaffSystem;
    public barRenderers: BarRendererBase[] = [];
    public x: number = 0;
    public y: number = 0;
    public height: number = 0;
    public index: number = 0;
    public staffIndex: number = 0;

    public isVisible = false;
    private _emptyBarCount = 0;

    public get isFirstInSystem() {
        return this.system.firstVisibleStaff === this;
    }

    /**
     * The effect bands above the staff. The list is shared with the staves at the same position in
     * the other staff systems of the layout and must not be changed once the first system is built.
     */
    public topEffectInfos: EffectBandInfo[] = [];
    /**
     * The effect bands below the staff, shared like {@link topEffectInfos}.
     */
    public bottomEffectInfos: EffectBandInfo[] = [];
    private _activeTopEffects: ActiveEffectBand[] | null = null;
    private _activeBottomEffects: ActiveEffectBand[] | null = null;

    /** The effects of {@link topEffectInfos} that can create glyphs on this staff. */
    public get activeTopEffects(): ActiveEffectBand[] {
        let active = this._activeTopEffects;
        if (active === null) {
            active = this._activeEffects(this.topEffectInfos, true);
            this._activeTopEffects = active;
        }
        return active;
    }

    /** The effects of {@link bottomEffectInfos} that can create glyphs on this staff. */
    public get activeBottomEffects(): ActiveEffectBand[] {
        let active = this._activeBottomEffects;
        if (active === null) {
            active = this._activeEffects(this.bottomEffectInfos, false);
            this._activeBottomEffects = active;
        }
        return active;
    }

    private _activeEffects(infos: EffectBandInfo[], top: boolean): ActiveEffectBand[] {
        const key = this.index * 2 + (top ? 0 : 1);
        const shared = this.system.layout.activeEffects;
        const existing = shared.get(key);
        if (existing !== undefined) {
            return existing;
        }
        const notation = this.system.layout.renderer.settings.notation;
        const active: ActiveEffectBand[] = [];
        for (let i = 0; i < infos.length; i++) {
            const effect = infos[i].effect;
            if (
                notation.isNotationElementVisible(effect.notationElement) &&
                (!effect.hideOnMultiTrack || this.trackIndex === 0)
            ) {
                // fallback order: the declaration index in the staff's infos
                active.push(new ActiveEffectBand(effect, infos[i].order ?? i));
            }
        }
        if (
            this.modelStaff.track.score.stylesheet.showFirstTrackLyrics &&
            this.trackIndex === 0 &&
            this.modelStaff.index === 0 &&
            this.isCascadePrimary &&
            notation.isNotationElementVisible(NotationElement.EffectLyrics)
        ) {
            const source = ModelUtils.getSharedLyricsSource(this.system.layout.renderer.tracks!);
            const above = this.modelStaff.track.score.stylesheet.lyricsPlacement === LyricsPlacement.Above;
            if (source && above === top) {
                const effect = above ? sharedLyricsAboveEffectInfo : sharedLyricsBelowEffectInfo;
                active.push(new ActiveEffectBand(effect, infos.length, source));
            }
        }
        shared.set(key, active);
        return active;
    }

    /**
     * This is the index of the track being rendered. This is not the index of the track within the model,
     * but the n-th track being rendered. It is the index of the {@link ScoreRenderer.tracks} array defining
     * which tracks should be rendered.
     * For single-track rendering this will always be zero.
     */
    public trackIndex: number = 0;
    public modelStaff: Staff;

    public get staffId(): string {
        return this._factory.staffId;
    }

    /**
     * The index of the earliest system holding the start of a curve that continues past this staff's system,
     * `Number.MAX_SAFE_INTEGER` when none does. A partial update of the following systems starts at it.
     */
    public openCurveStartSystem: number = Number.MAX_SAFE_INTEGER;

    /** The bows continuing past this staff's system, in the order they were placed; rebuilt by every finalize. */
    public readonly openBows: Bow[] = [];
    /** The bows passing this staff's system with both ends elsewhere; painted by the first renderer. */
    public readonly passingBows: Bow[] = [];

    /**
     * The container of the first (`first`) or last beat on this staff of the voice at index `voice`; `null` where the
     * bar there has none.
     */
    public edgeBeat(voice: number, first: boolean): BeatContainerGlyph | null {
        const renderers = this.barRenderers;
        const voices = renderers[first ? 0 : renderers.length - 1].voiceContainer.beatGlyphs;
        const beats = voice < voices.length ? voices[voice] : null;
        const beat = beats !== null && beats.length > 0 ? beats[first ? 0 : beats.length - 1] : null;
        return beat instanceof BeatContainerGlyph ? beat : null;
    }

    public get cascadePriority(): number {
        return this._factory.cascadePriority;
    }

    private _isCascadePrimary: boolean = false;
    private _isCascadePrimaryComputed: boolean = false;
    public get isCascadePrimary(): boolean {
        if (!this._isCascadePrimaryComputed) {
            this._isCascadePrimary = StaffDisplayResolver.computeCascadePrimary(this);
            this._isCascadePrimaryComputed = true;
        }
        return this._isCascadePrimary;
    }

    public get systemIndex(): number {
        return this.system.index;
    }

    public get cascadeSiblings(): Iterable<IStaffDisplayContext> {
        return this.staffTrackGroup.staves;
    }

    /**
     * This is the visual offset from top where the
     * Staff contents actually start. Used for grouping
     * using a accolade
     */
    public staffTop: number = 0;

    public topPadding: number = 0;
    public bottomPadding: number = 0;

    /**
     * This is the visual offset from top where the
     * Staff contents actually ends. Used for grouping
     * using a accolade
     */
    public staffBottom: number = 0;

    public get contentTop() {
        return this.y + this.staffTop + this.topPadding + this.topOverflow;
    }

    public get contentBottom() {
        return this.y + this.topPadding + this.topOverflow + this.staffBottom;
    }

    public constructor(system: StaffSystem, trackIndex: number, staff: Staff, factory: BarRendererFactory) {
        this._factory = factory;
        this.trackIndex = trackIndex;
        this.modelStaff = staff;
        this.system = system;
        this._updateVisibility();
    }

    /**
     * Fills {@link topEffectInfos} and {@link bottomEffectInfos} with the effect bands of the factory
     * that apply to this staff.
     */
    public createEffectInfos(): void {
        const staff = this.modelStaff;
        for (const b of this._factory.effectBands) {
            if (b.shouldCreate && !b.shouldCreate!(staff)) {
                continue;
            }

            switch (b.mode) {
                case EffectBandMode.OwnedTop:
                case EffectBandMode.SharedTop:
                    this.topEffectInfos.push(b);
                    break;

                case EffectBandMode.OwnedBottom:
                case EffectBandMode.SharedBottom:
                    this.bottomEffectInfos.push(b);
                    break;
            }
        }
    }

    /**
     * Prepares the staff to be filled with bars again; the effect band setup is kept.
     */
    public reset(): void {
        this.resetSharedLayoutData();
        while (this.barRenderers.length > 0) {
            this.barRenderers.pop();
        }
        this.x = 0;
        this.y = 0;
        this.height = 0;
        this.staffTop = 0;
        this.staffBottom = 0;
        this.topPadding = 0;
        this.bottomPadding = 0;
        this.topOverflow = 0;
        this.bottomOverflow = 0;
        this._emptyBarCount = 0;
        if (this._systemSkyline) {
            this._systemSkyline.reset();
        }
        this._updateVisibility();
    }

    public getSharedLayoutData<T>(key: string, def: T): T {
        if (this._sharedLayoutData.has(key)) {
            return this._sharedLayoutData.get(key) as T;
        }
        return def;
    }

    public setSharedLayoutData<T>(key: string, def: T): void {
        this._sharedLayoutData.set(key, def);
    }

    public registerStaffTop(offset: number): void {
        if (offset > this.staffTop) {
            this.staffTop = offset;
        }
    }

    public registerStaffBottom(offset: number): void {
        if (offset > this.staffBottom) {
            this.staffBottom = offset;
        }
    }

    public addBarRenderer(renderer: BarRendererBase): void {
        renderer.staff = this;
        renderer.index = this.barRenderers.length;
        renderer.reLayout();
        this.barRenderers.push(renderer);
        this.system.layout.registerBarRenderer(this.staffId, renderer);
        if (this._isEmptyBar(renderer)) {
            this._emptyBarCount++;
        }
        this._updateVisibility();
    }

    private _isEmptyBar(renderer: BarRendererBase): boolean {
        if (!renderer.bar.isEmpty && !renderer.bar.isRestOnly) {
            return false;
        }
        // An otherwise empty part can carry the vocal line of a hidden track.
        for (const band of renderer.topEffects.bands) {
            if (band.voice.bar !== renderer.bar) {
                return false;
            }
        }
        for (const band of renderer.bottomEffects.bands) {
            if (band.voice.bar !== renderer.bar) {
                return false;
            }
        }
        return true;
    }

    private _updateVisibility() {
        const stylesheet = this.modelStaff.track.score.stylesheet;
        const canHideEmptyStaves =
            stylesheet.hideEmptyStaves && (stylesheet.hideEmptyStavesInFirstSystem || this.system.index > 0);
        if (canHideEmptyStaves) {
            this.isVisible = this._emptyBarCount < this.barRenderers.length;
        } else {
            this.isVisible = true;
        }
    }

    /**
     * Creates and lays out the renderer of the bar as if it were the next bar of this staff,
     * without adding it.
     */
    public createBarRenderer(
        bar: Bar,
        layoutingInfo: BarLayoutingInfo,
        additionalMultiBarsRestBars: Bar[] | null
    ): BarRendererBase {
        const renderer = this._factory.create(this.system.layout.renderer, bar);

        renderer.topEffects.infos = this.activeTopEffects;
        renderer.bottomEffects.infos = this.activeBottomEffects;

        renderer.additionalMultiRestBars = additionalMultiBarsRestBars;
        renderer.staff = this;
        renderer.index = this.barRenderers.length;
        renderer.layoutingInfo = layoutingInfo;
        renderer.doLayout();
        this.system.layout.registerBarRenderer(this.staffId, renderer);
        return renderer;
    }

    public addBar(bar: Bar, layoutingInfo: BarLayoutingInfo, additionalMultiBarsRestBars: Bar[] | null): void {
        const renderer = this._factory.create(this.system.layout.renderer, bar);

        renderer.topEffects.infos = this.activeTopEffects;
        renderer.bottomEffects.infos = this.activeBottomEffects;

        renderer.additionalMultiRestBars = additionalMultiBarsRestBars;
        renderer.staff = this;
        renderer.index = this.barRenderers.length;
        renderer.layoutingInfo = layoutingInfo;
        renderer.doLayout();

        this.barRenderers.push(renderer);
        this.system.layout.registerBarRenderer(this.staffId, renderer);
        if (this._isEmptyBar(renderer)) {
            this._emptyBarCount++;
        }
        this._updateVisibility();
    }

    public revertLastBar(): BarRendererBase {
        this.resetSharedLayoutData();

        const lastBar: BarRendererBase = this.barRenderers[this.barRenderers.length - 1];
        this.barRenderers.splice(this.barRenderers.length - 1, 1);
        this.topOverflow = 0;
        this.bottomOverflow = 0;
        for (const r of this.barRenderers) {
            r.afterStaffBarReverted();
        }

        if (this._isEmptyBar(lastBar)) {
            this._emptyBarCount--;
        }
        this._updateVisibility();

        return lastBar;
    }

    public resetSharedLayoutData() {
        // Map.clear() allocates a fresh hash table in V8 even when the map is empty.
        if (this._sharedLayoutData.size > 0) {
            this._sharedLayoutData.clear();
        }
    }

    public resetOverflows() {
        this.topOverflow = 0;
        this.bottomOverflow = 0;
        this.staffBottom = 0;
    }

    public topOverflow = 0;
    public registerOverflowTop(overflow: number) {
        if (overflow > this.topOverflow) {
            this.topOverflow = overflow;
        }
    }

    public bottomOverflow = 0;
    public registerOverflowBottom(overflow: number) {
        if (overflow > this.bottomOverflow) {
            this.bottomOverflow = overflow;
        }
    }

    private _systemSkyline: StaffSystemSkyline | null = null;

    /**
     * Full placement surface of the finalized staff: content (notes/beams/ties) + the structural bar
     * header (clef/key/time via each renderer's pre/post-beat skylines) + the placed effect bands.
     */
    public get systemSkyline(): StaffSystemSkyline {
        if (!this._systemSkyline) {
            const scratch = this.system.layout.renderer.layout!.skylineScratch;
            this._systemSkyline = new StaffSystemSkyline(
                this.staffIndex,
                this.system.index,
                0,
                Number.MAX_SAFE_INTEGER,
                scratch
            );
        }
        return this._systemSkyline;
    }

    private _contentOnlyResolved: boolean = false;
    private _contentOnlyTop: boolean = false;
    private _contentOnlyBottom: boolean = false;

    private _resolveContentOnly(): void {
        if (!this._contentOnlyResolved) {
            this._contentOnlyTop = RenderStaff._anyIgnoresStructuralHeader(this.topEffectInfos);
            this._contentOnlyBottom = RenderStaff._anyIgnoresStructuralHeader(this.bottomEffectInfos);
            this._contentOnlyResolved = true;
        }
    }

    private static _anyIgnoresStructuralHeader(infos: EffectBandInfo[]): boolean {
        for (const i of infos) {
            if (i.effect.ignoresStructuralHeader) {
                return true;
            }
        }
        return false;
    }

    /** True if an effect band above this staff ignores the structural header (queries the content-only up side). */
    public get placesTopAgainstContentOnly(): boolean {
        this._resolveContentOnly();
        return this._contentOnlyTop;
    }

    /** True if an effect band below this staff ignores the structural header (queries the content-only down side). */
    public get placesBottomAgainstContentOnly(): boolean {
        this._resolveContentOnly();
        return this._contentOnlyBottom;
    }

    private static _unionBarLocalIntoStaffSkyline(
        renderer: BarRendererBase,
        sky: StaffSystemSkyline,
        contentUp: Skyline | null,
        contentDown: Skyline | null
    ): void {
        const bar = renderer.barLocalSkylineOrNull;
        const pre = renderer.preBeatLocalSkylineOrNull;
        const post = renderer.postBeatLocalSkylineOrNull;
        if (!bar && !pre && !post) {
            return;
        }
        const baseX = renderer.x;
        const empty = BarLocalSkyline.empty;
        const barSky = bar ?? empty;
        const preSky = pre ?? empty;
        const postSky = post ?? empty;
        // Post-beat segments live in post-beat-group-local coords; shift by the
        // group's final x (settled by scaleToWidth) before unioning.
        const postBaseX = baseX + renderer.postBeatGroupOffset;

        // Full surface = content (bar) + structural header (pre/post).
        sky.upSky.unionShifted3(barSky.upSky, baseX, preSky.upSky, baseX, postSky.upSky, postBaseX);
        sky.downSky.unionShifted3(barSky.downSky, baseX, preSky.downSky, baseX, postSky.downSky, postBaseX);

        // Content-only surface = bar content, header excluded by construction.
        if (bar) {
            contentUp?.unionShifted(bar.upSky, baseX);
            contentDown?.unionShifted(bar.downSky, baseX);
        }
    }

    /**
     * Performs an early calculation of the expected staff height for the size calculation in the
     * accolade (e.g. for braces). This typically happens after the first bar renderers were created
     * and we can do an early placement of the render staffs.
     */
    public calculateHeightForAccolade() {
        this._applyStaffPaddings();

        this.height = this.barRenderers.length > 0 ? this.barRenderers[0].height : 0;

        if (this.height > 0) {
            this.height += Math.ceil(this.topPadding + this.topOverflow + this.bottomOverflow + this.bottomPadding);
        }
    }

    private _applyStaffPaddings() {
        const isFirst = this.index === 0;
        const isLast = this.index === this.system.staves.length - 1;
        const settings = this.system.layout.renderer.settings.display;
        this.topPadding = isFirst ? settings.firstNotationStaffPaddingTop : settings.notationStaffPaddingTop;
        this.bottomPadding = isLast ? settings.lastNotationStaffPaddingBottom : settings.notationStaffPaddingBottom;
    }

    /**
     * Places the attribution of the layout on the first system: above its first visible staff or below its last one,
     * at the bar chosen by the layout, after the effect placement so that it never displaces notation. Space the
     * staves reserve anyway is used first; the height it adds beyond that is recorded on the system
     * ({@link StaffSystem.attributionHeight}) and taken from the bottom page margin by the layout.
     * Height above can only be added while the first visible staff is finalized, so that staff decides whenever the
     * mark goes above; the last visible staff decides between below and above where above adds no height.
     */
    private _placeAttribution(placement: EffectSystemPlacement): void {
        for (let i = 0; i < this.barRenderers.length; i++) {
            this.barRenderers[i].attribution = null;
            this.barRenderers[i].attributionLabel = null;
        }
        const layout = this.system.layout;
        const glyph = layout.attribution;
        const index = layout.attributionRendererIndex(this.system);
        if (glyph === null || index < 0 || index >= this.barRenderers.length) {
            return;
        }
        const isFirst = this.isFirstInSystem;
        const isLast = this._isLastVisibleInSystem();
        if (!isFirst && !isLast) {
            return;
        }

        const side = layout.renderer.settings.display.attributionSide;
        const natural = layout.attributionAtSystemEnd ? AttributionSide.Above : AttributionSide.Below;
        // the height the natural side may add before the mark changes sides
        const tolerance = this.barRenderers[index].smuflMetrics.oneStaffSpace;
        if (isFirst) {
            glyph.placed = false;
            glyph.fitsAbove = false;
            if (side !== AttributionSide.Below) {
                const top = this.barRenderers[index];
                const topStart = RenderStaff._attributionStart(glyph, top, layout.attributionAtSystemEnd);
                const restAbove = this._attributionRestAbove(placement, glyph, top, topStart);
                const reservedAbove = Math.max(placement.systemSkyline.upSky.maxHeight(), top.staffTopClearance);
                const addedAbove = RenderStaff._addedHeight(restAbove + glyph.height, reservedAbove);
                glyph.restAbove = restAbove;
                glyph.fitsAbove = addedAbove === 0;
                // below the last staff of a system with several staves, the mark would sit between two systems
                let aboveNow: boolean;
                if (side === AttributionSide.Above) {
                    aboveNow = true;
                } else if (natural === AttributionSide.Above) {
                    aboveNow = addedAbove <= tolerance || !isLast;
                } else {
                    aboveNow = !isLast && !this.system.isLast;
                }
                if (aboveNow) {
                    this._commitAttributionAbove(placement, glyph, top, topStart, restAbove, true);
                }
            }
        }
        if (!isLast || glyph.placed) {
            return;
        }

        const r = this.barRenderers[index];
        const xStart = RenderStaff._attributionStart(glyph, r, layout.attributionAtSystemEnd);
        const downSky = placement.systemSkyline.downSky;
        const floor = r.staffBottomClearance;
        const gap = r.smuflMetrics.oneStaffSpace * 0.5;
        const rest = RenderStaff.restBeside(downSky, xStart, xStart + glyph.width, floor, gap);
        const reserved = Math.max(downSky.maxHeight(), this.bottomOverflow, floor);
        const addedBelow = RenderStaff._addedHeight(rest + glyph.height, reserved);
        // at the system end only a single staff gets here, when above would add more than the tolerance
        const above =
            side === AttributionSide.Automatic &&
            (natural === AttributionSide.Above ? addedBelow > 0 : addedBelow > tolerance && glyph.fitsAbove);
        if (above) {
            const first = this.system.firstVisibleStaff!;
            const firstRenderer = first.barRenderers[index];
            this._commitAttributionAbove(
                placement,
                glyph,
                firstRenderer,
                RenderStaff._attributionStart(glyph, firstRenderer, layout.attributionAtSystemEnd),
                glyph.restAbove,
                first === this
            );
            return;
        }

        const outer = rest + glyph.height;
        this._carryAttribution(glyph, r, xStart);
        glyph.y = r.height + rest;
        downSky.insert(xStart, xStart + glyph.width, outer, 0);
        this.registerOverflowBottom(Math.ceil(outer));
    }

    /** The whole pixels a mark reaching `outer` adds to a staff side that reserves `reserved`. */
    private static _addedHeight(outer: number, reserved: number): number {
        return Math.max(0, Math.ceil(outer - 0.01) - Math.ceil(reserved - 0.01));
    }

    private static _attributionStart(glyph: AttributionGlyph, r: BarRendererBase, atEnd: boolean): number {
        return atEnd ? r.x + r.width - glyph.width : r.x;
    }

    /**
     * The lowest distance above the staff at which the attribution keeps its gap to the content and the items
     * around it: in free space between placed items, at most above everything placed.
     */
    private _attributionRestAbove(
        placement: EffectSystemPlacement,
        glyph: AttributionGlyph,
        r: BarRendererBase,
        xStart: number
    ): number {
        const xEnd = xStart + glyph.width;
        const gap = r.smuflMetrics.oneStaffSpace * 0.5;
        const rest = RenderStaff.restBeside(placement.systemSkyline.upSky, xStart, xEnd, r.staffTopClearance, gap);
        return Math.min(rest, placement.freeAbove(this, xStart, xEnd, glyph.height, gap, r.staffTopClearance));
    }

    /** The lowest distance from the staff at which a box over `[xStart, xEnd)` clears the skyline by `gap`. */
    public static restBeside(sky: Skyline, xStart: number, xEnd: number, floor: number, gap: number): number {
        let rest = Math.max(sky.maxHeightInRange(xStart, xEnd), floor) + gap;
        // marks beside it which reach out next to it keep the same gap horizontally
        const beside = Math.max(sky.maxHeightInRange(xStart - gap, xStart), sky.maxHeightInRange(xEnd, xEnd + gap));
        if (beside > rest) {
            rest = beside + gap;
        }
        return rest;
    }

    /**
     * Puts the attribution above the first visible staff. `live` is set while that staff is being finalized; later,
     * the mark only goes there when it fits into the height the staff already reserves.
     */
    private _commitAttributionAbove(
        placement: EffectSystemPlacement,
        glyph: AttributionGlyph,
        r: BarRendererBase,
        xStart: number,
        rest: number,
        live: boolean
    ): void {
        const staff = r.staff!;
        const top = rest + glyph.height;
        staff._carryAttribution(glyph, r, xStart);
        glyph.y = -top;
        if (live) {
            placement.systemSkyline.upSky.insert(xStart, xStart + glyph.width, top, 0);
            staff.registerOverflowTop(Math.ceil(top));
        } else {
            staff.systemSkyline.upSky.insert(xStart, xStart + glyph.width, top, 0);
        }
    }

    // the staff's overflows when the attribution was put on it, curves registered on the staff included
    private _topBeforeAttribution: number = 0;
    private _bottomBeforeAttribution: number = 0;

    private _carryAttribution(glyph: AttributionGlyph, r: BarRendererBase, xStart: number): void {
        this._topBeforeAttribution = this.topOverflow;
        this._bottomBeforeAttribution = this.bottomOverflow;
        glyph.renderer = r;
        glyph.x = xStart - r.x;
        glyph.placed = true;
        r.attribution = glyph;
        if (glyph.hasLabel) {
            // painted with the texts of the first bar, apart from the staff lines holding the logo
            const first = this.system.firstVisibleStaff ?? this;
            first.barRenderers[0].attributionLabel = glyph;
        }
    }

    /** The height the attribution on this staff adds beyond what its bars and the staff itself reserved. */
    private _recordAttributionHeight(): void {
        for (let i = 0; i < this.barRenderers.length; i++) {
            const a = this.barRenderers[i].attribution;
            if (a !== null && a.renderer.staff === this) {
                const above = a.y < 0;
                let reserved = above ? this._topBeforeAttribution : this._bottomBeforeAttribution;
                for (let k = 0; k < this.barRenderers.length; k++) {
                    const r = this.barRenderers[k];
                    reserved = Math.max(reserved, above ? r.topOverflow : r.bottomOverflow);
                }
                const extra = (above ? this.topOverflow : this.bottomOverflow) - reserved;
                if (extra > this.system.attributionHeight) {
                    this.system.attributionHeight = extra;
                }
                return;
            }
        }
    }

    private _isLastVisibleInSystem(): boolean {
        const staves = this.system.allStaves;
        for (let i = staves.length - 1; i >= 0; i--) {
            if (staves[i].isVisible) {
                return staves[i] === this;
            }
        }
        return false;
    }

    public finalizeStaff(): void {
        Profiler.begin('layout.finalizeStaff');
        this._applyStaffPaddings();

        this.height = 0;

        const placement = this.system.layout.effectPlacement;
        const sky = placement.systemSkyline;
        sky.reset();
        const content = placement.contentSkyline;
        content.reset();
        // only the sides an effect band queries are built
        const contentUp = this.placesTopAgainstContentOnly ? content.upSky : null;
        const contentDown = this.placesBottomAgainstContentOnly ? content.downSky : null;

        const bows = this.system.layout.bows;
        for (const renderer of this.barRenderers) {
            renderer.finalizeOwnedTies();
            renderer.finalizeEffectBandSpans();
            bows.collect(renderer);

            if (renderer.height > this.height) {
                this.height = renderer.height;
            }
            RenderStaff._unionBarLocalIntoStaffSkyline(renderer, sky, contentUp, contentDown);
        }

        bows.place(this, sky, contentUp, contentDown);
        placement.place(this);
        this._placeAttribution(placement);
        placement.apply(this);
        this._recordAttributionHeight();
        this.systemSkyline.copyFrom(sky);

        if (this.height > 0) {
            this.height += this.topPadding + this.topOverflow + this.bottomOverflow + this.bottomPadding;
        }

        this.height = Math.ceil(this.height);

        this._updateVisibility();
        Profiler.end('layout.finalizeStaff');
    }

    public paint(cx: number, cy: number, canvas: ICanvas, startIndex: number, count: number): void {
        if (this.height === 0 || count === 0) {
            return;
        }

        // canvas.color = Color.random();
        // canvas.fillRect(cx + this.x, cy + this.y, this.system.width - this.x, this.height);

        const end = Math.min(startIndex + count, this.barRenderers.length);
        const x = cx + this.x;
        const y = cy + this.y;
        if (startIndex < end) {
            this.barRenderers[startIndex].paintStaffLines(x, y, canvas, this.barRenderers, startIndex, end);
            for (let i = startIndex; i < end; i++) {
                this.barRenderers[i].paint(x, y, canvas);
            }
        }

        // partial rendering: the bar after the range can reach into it (e.g. a bar number centred on its barline)
        if (end < this.barRenderers.length) {
            this.barRenderers[end].paintLeftOverhang(x, y, canvas);
        }
    }
}
