import { RenderingResources } from '@coderline/alphatab/RenderingResources';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { StaveProfile } from '@coderline/alphatab/StaveProfile';
import type { Staff } from '@coderline/alphatab/model/Staff';

/**
 * Lists the different modes in which the staves and systems are arranged.
 * @public
 */
export enum SystemsLayoutMode {
    /**
     * Use the automatic alignment system provided by alphaTab (default)
     */
    Automatic = 0,

    /**
     * Use the systems layout and sizing information stored from the score model.
     */
    UseModelLayout = 1
}

/**
 * Lists the places in the first system where alphaTab places its attribution.
 * @since 1.10.0
 * @public
 */
export enum AttributionPosition {
    /**
     * At the clef, key and time signature of the first bar, aligned with the start of the staff.
     */
    FirstBar = 0,

    /**
     * At the end of the first system, aligned with the end of its last bar. The horizontal layout has no system end
     * and places the attribution at the first bar.
     */
    FirstSystemEnd = 1
}

/**
 * Lists the sides of the first system on which alphaTab places its attribution.
 * @since 1.10.0
 * @public
 */
export enum AttributionSide {
    /**
     * The position's own side, above for {@link AttributionPosition.FirstSystemEnd} and below for
     * {@link AttributionPosition.FirstBar}, while the attribution adds at most one staff space of height there;
     * otherwise the other side when it has room without adding height. Below the system is only used where nothing
     * but the score's end follows the lowest staff, or the system has a single staff, so the attribution never sits
     * between the staves of two systems.
     */
    Automatic = 0,

    /**
     * Above the first staff of the system.
     */
    Above = 1,

    /**
     * Below the last staff of the system.
     */
    Below = 2
}

/**
 * The display settings control how the general layout and display of alphaTab is done.
 * @remarks
 * The alphaTab logo in the rendered score (the attribution) cannot be turned off. Its position and an optional label are
 * configurable ({@link attributionPosition}, {@link attributionSide}, {@link attributionLabel}). It must stay visible
 * in the rendered output; removing, hiding, covering or cropping it requires permission from the alphaTab
 * maintainers, see [Attribution](https://alphatab.net/docs/attribution).
 * @json
 * @json_declaration
 * @public
 */
export class DisplaySettings {
    /**
     * The zoom level of the rendered notation.
     * @since 0.9.6
     * @category Display
     * @defaultValue `1.0`
     * @remarks
     * AlphaTab can scale up or down the rendered music notation for more optimized display scenarios. By default music notation is rendered at 100% scale (value 1) and can be scaled up or down by
     * percental values.
     */
    public scale: number = 1.0;

    /**
     * The default stretch force to use for layouting.
     * @since 0.9.6
     * @category Display
     * @defaultValue `1`
     * @remarks
     * The stretch force is a setting that controls the spacing of the music notation. AlphaTab uses a varaint of the Gourlay algorithm for spacing which has springs and rods for
     * aligning elements. This setting controls the "strength" of the springs. The stronger the springs, the wider the spacing.
     *
     * | Force 1                                                      | Force 0.5                                             |
     * |--------------------------------------------------------------|-------------------------------------------------------|
     * | ![Default](https://alphatab.net/img/reference/property/stretchforce-default.png) | ![0.5](https://alphatab.net/img/reference/property/stretchforce-half.png) |
     */
    public stretchForce: number = 1.0;

    /**
     * The proportional spacing ratio between successive note durations.
     * @since 1.9.0
     * @category Display
     * @defaultValue `Math.SQRT2` (≈ 1.414, matches Dorico's default)
     * @remarks
     * Controls the *shape* of the horizontal spacing curve - how much wider a note of duration `2d` is rendered relative to a note of duration `d`.
     * AlphaTab uses a power-law spacing model (the same approach used by Dorico, MuseScore and Finale): doubling the note duration multiplies its
     * allocated horizontal space by `spacingRatio`.
     *
     * Reference values for cross-application comparison:
     *
     * | Application / Style        | Ratio                | Character                          |
     * |----------------------------|----------------------|------------------------------------|
     * | Dorico default             | √2 ≈ 1.414           | Tight, efficient, orchestral       |
     * | MuseScore default          | 1.5                  | Balanced, general-purpose          |
     * | Finale default (Fibonacci) | φ ≈ 1.618            | Loose, traditional engraving       |
     *
     * AlphaTab defaults to `√2` (Dorico's value). This produces tighter spacing at long
     * durations than the alternatives, which matters for guitar tablature where rest bars and
     * whole notes are common - looser ratios make those bars dominate system width.
     *
     * This setting is orthogonal to {@link stretchForce}: `spacingRatio` controls the *shape* of the spacing (proportions between durations),
     * `stretchForce` controls the overall *density* (how tightly or loosely the music is packed). Both can be adjusted independently.
     *
     * Values are clamped to the range `[1.2, 2.0]`. A value of `1.0` would produce equal spacing for all durations and is rejected.
     */
    public spacingRatio: number = Math.SQRT2;

    /**
     * The layouting mode used to arrange the the notation.
     * @remarks
     * AlphaTab has various layout engines that arrange the rendered bars differently. This setting controls which layout mode is used.
     *
     * @since 0.9.6
     * @category Display
     * @defaultValue `LayoutMode.Page`
     */
    public layoutMode: LayoutMode = LayoutMode.Page;

    /**
     * The stave profile defining which staves are shown for the music sheet.
     * @since 0.9.6
     * @category Display
     * @defaultValue `StaveProfile.Default`
     * @remarks
     * AlphaTab has various stave profiles that define which staves will be shown in for the rendered tracks. Its recommended
     * to keep this on {@link StaveProfile.Default} and rather rely on the options available ob {@link Staff} level
     * @deprecated Set the notation visibility by modifying the {@link Staff} properties.
     */
    public staveProfile: StaveProfile = StaveProfile.Default;

    /**
     * Limit the displayed bars per system (row). (-1 for automatic mode)
     * @since 0.9.6
     * @category Display
     * @defaultValue `-1`
     * @remarks
     * This setting sets the number of bars that should be put into one row during layouting. This setting is only respected
     * when using the {@link LayoutMode.Page} where bars are aligned in systems. [Demo](https://alphatab.net/docs/showcase/layouts#page-layout-5-bars-per-row).
     */
    public barsPerRow: number = -1;

    /**
     * The bar start index to start layouting with.
     * @since 0.9.6
     * @category Display
     * @defaultValue `1`
     * @remarks
     * This setting sets the index of the first bar that should be rendered from the overall song. This setting can be used to
     * achieve a paging system or to only show partial bars of the same file. By this a tutorial alike display can be achieved
     * that explains various parts of the song. Please note that this is the bar number as shown in the music sheet (1-based) not the array index (0-based).
     * [Demo](https://alphatab.net/docs/showcase/layouts#page-layout-bar-5-to-8)
     */
    public startBar: number = 1;

    /**
     * The total number of bars that should be rendered from the song. (-1 for all bars)
     * @since 0.9.6
     * @category Display
     * @defaultValue `-1`
     * @remarks
     * This setting sets the number of bars that should be rendered from the overall song. This setting can be used to
     * achieve a paging system or to only show partial bars of the same file. By this a tutorial alike display can be achieved
     * that explains various parts of the song. [Demo](https://alphatab.net/docs/showcase/layouts)
     */
    public barCount: number = -1;

    /**
     * The number of bars that should be placed within one partial render.
     * @since 0.9.6
     * @category Display
     * @defaultValue `10`
     * @remarks
     * AlphaTab renders the whole music sheet in smaller chunks named "partials". This is to reduce the risk of
     * encountering browser performance restrictions and it gives faster visual feedback to the user. This
     * setting controls how many bars are placed within such a partial.
     */
    public barCountPerPartial: number = 10;

    /**
     * The minimum fullness ratio at which the last system in a flow is justified to fill the
     * available staff width.
     * @since 1.9.0
     * @category Display
     * @defaultValue `1`
     * @remarks
     * The "fullness" of a system is its natural unjustified width divided by the available
     * staff width. The last system is stretched to full width only when its fullness is
     * **greater than or equal to** this threshold; otherwise it renders at its natural width.
     *
     * Following industry convention (Dorico, MuseScore), a sparsely populated final system
     * looks better compact than spread across the full page. The threshold lets users tune
     * where that boundary sits.
     *
     * Common values:
     *
     * - `1` (default) — never justify the last system. Equivalent to the legacy
     *   `justifyLastSystem = false` behaviour.
     * - `0` — always justify the last system, even when sparse. Equivalent to the legacy
     *   `justifyLastSystem = true` behaviour.
     * - `0.4`–`0.7` — Dorico/MuseScore-style: justify when the last system is reasonably full,
     *   leave compact when only a few bars trail.
     *
     * The threshold is bypassed when the last system is naturally wider than the available
     * staff width - in that case the system still compresses to fit, since otherwise content
     * would overflow horizontally.
     *
     * Values outside `[0, 1]` are clamped.
     */
    public lastSystemFillThreshold: number = 1;

    /**
     * Whether to justify also the last system in page layouts.
     *
     * @remarks
     * @deprecated Use {@link lastSystemFillThreshold} for fine-grained control over when the
     * last system is justified. This property is now a thin wrapper:
     *
     * - **Get** returns `true` when {@link lastSystemFillThreshold} is less than `1` (i.e. some
     *   degree of last-system justification is enabled), `false` otherwise.
     * - **Set** to `true` writes `lastSystemFillThreshold = 0` (always justify regardless of
     *   fullness). Set to `false` writes `lastSystemFillThreshold = 1` (never justify).
     *
     * | Justification Disabled                                       | Justification Enabled                                |
     * |--------------------------------------------------------------|-------------------------------------------------------|
     * | ![Disabled](https://alphatab.net/img/reference/property/justify-last-system-false.png) | ![Enabled](https://alphatab.net/img/reference/property/justify-last-system-true.png) |
     *
     * @since 1.3.0
     * @category Display
     * @defaultValue `false`
     * @json_read_only
     */
    public get justifyLastSystem(): boolean {
        return this.lastSystemFillThreshold < 1;
    }
    public set justifyLastSystem(value: boolean) {
        this.lastSystemFillThreshold = value ? 0 : 1;
    }

    /**
     * Allows adjusting of the used fonts and colors for rendering.
     * @json_partial_names
     * @since 0.9.6
     * @category Display
     * @defaultValue `false`
     * @domWildcard
     * @remarks
     * AlphaTab allows configuring the colors and fonts used for rendering via the rendering resources settings. Please note that as of today
     * this is the primary way of changing the way how alphaTab styles elements. CSS styling in the browser cannot be guaranteed to work due to its flexibility.
     *
     *
     * Due to space reasons in the following table the common prefix of the settings are removed. Please refer to these examples to eliminate confusion on the usage:
     *
     * | Platform   | Prefix                    | Example Usage                                                                      |
     * |------------|---------------------------|------------------------------------------------------------------------------------|
     * | JavaScript | `display.resources.`      | `api.settings.fillFromJson({ display: { resources: { mainGlyphColor: '...' } } })` |
     * | JSON       | `display.resources.`      | `var settings = { display: { resources: { mainGlyphColor: '...' } } };`            |
     * | JSON       | `resources.`              | `var settings = { resources: { mainGlyphColor: '...' } };`                         |
     * | .net       | `Display.Resources.`      | `settings.Display.Resources.MainGlyphColor = ...`                                  |
     * | Kotlin     | `display.resources.`      | `settings.display.resources.mainGlyphColor = ...`                                  |
     *
     * The properties of a `Settings` object hold `Font` and `Color` objects. Assigning a text to them, as in
     * `api.settings.display.resources.mainGlyphColor = '#fff'`, does not work. Use `fillFromJson` as above, or create
     * the object: `alphaTab.model.Color.fromJson('#fff')`.
     *
     * ## Types
     *
     * ### Fonts
     *
     * For the JavaScript platform any font that might be installed on the client machines can be used.
     * Any additional fonts can be added via WebFonts. The rendering of the score will be delayed until it is detected that the font was loaded.
     * Simply use any CSS font property compliant string as configuration. Relative font sizes with percentual values are not supported, remaining values will be considered if supported.
     *
     * {@since 1.2.3} Multiple fonts are also supported for the Web version. alphaTab will check if any of the fonts in the list is loaded instead of all. If none is available at the time alphaTab is initialized, it will try to initiate the load of the specified fonts individual through the Browser Font APIs.
     *
     * For the .net platform any installed font on the system can be used. Simply construct the `Font` object to configure your desired fonts.
     *
     * ### Colors
     *
     * In JSON a color is a text in one of the formats `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`, `rgb(r,g,b)` or `rgba(r,g,b,a)`.
     *
     * {@since 1.10.0} Every other CSS color works too, like `var(--ink, #000)`, `currentColor`, `light-dark(#000, #fff)` or `oklch(0.7 0.2 30)`.
     * With the SVG engine, the browser resolves it where the score is shown, so the score follows a theme switch without a new render.
     * The HTML5 engine resolves it at every render. The other engines draw such colors in black.
     *
     * On .net and Kotlin simply construct the `Color` object to configure your desired color.
     */
    public resources: RenderingResources = new RenderingResources();

    /**
     * Adjusts the padding between the music notation and the border.
     * @remarks
     * Adjusts the padding between the music notation and the outer border of the container element.
     * The array is either:
     * * 2 elements: `[left-right, top-bottom]`
     * * 4 elements: ``[left, top, right, bottom]``
     * @since 0.9.6
     * @category Display
     * @defaultValue `[35, 35]`
     */
    public padding: number[] = [35, 35];

    // system paddings

    /**
     * The top padding applied to first system.
     * @since 1.4.0
     * @category Display
     * @defaultValue `0`
     */
    public firstSystemPaddingTop: number = 0;

    /**
     * The top padding applied systems beside the first one.
     * @since 1.4.0
     * @category Display
     * @defaultValue `10`
     */
    public systemPaddingTop: number = 10;

    /**
     * The bottom padding applied to systems beside the last one.
     * @since 1.4.0
     * @category Display
     * @defaultValue `10`
     */
    public systemPaddingBottom: number = 10;
    /**
     * The bottom padding applied to the last system.
     * @since 1.4.0
     * @category Display
     * @defaultValue `5`
     */
    public lastSystemPaddingBottom: number = 5;

    /**
     * The padding left to the track name label of the system.
     * @since 1.4.0
     * @category Display
     * @defaultValue `0`
     */
    public systemLabelPaddingLeft: number = 0;

    /**
     * The padding left to the track name label of the system.
     * @since 1.4.0
     * @category Display
     * @defaultValue `3`
     */
    public systemLabelPaddingRight: number = 3;

    /**
     * The padding between the accolade bar and the start of the bar itself.
     * @since 1.4.0
     * @category Display
     * @defaultValue `3`
     */
    public accoladeBarPaddingRight: number = 3;

    /**
     * The padding between inline tuning labels and the start of the tab staff.
     * @since 1.9.0
     * @category Display
     * @defaultValue `5`
     */
    public inlineTuningPaddingRight: number = 5;

    // Staff padding

    /**
     * The top padding applied to the first main notation staff (standard, tabs, numbered, slash).
     * @since 1.8.0
     * @category Display
     * @defaultValue `0`
     */
    public firstNotationStaffPaddingTop: number = 0;

    /**
     * The bottom padding applied to last main notation staff (standard, tabs, numbered, slash).
     * @since 1.8.0
     * @category Display
     * @defaultValue `0`
     */
    public lastNotationStaffPaddingBottom: number = 0;

    /**
     * The top padding applied to main notation staves (standard, tabs, numbered, slash).
     * @since 1.4.0
     * @category Display
     * @defaultValue `0`
     */
    public notationStaffPaddingTop: number = 0;

    /**
     * The bottom padding applied to main notation staves (standard, tabs, numbered, slash).
     * @since 1.4.0
     * @category Display
     * @defaultValue `0`
     */
    public notationStaffPaddingBottom: number = 0;

    /**
     * The top padding applied to effect annotation staffs.
     * @since 1.4.0
     * @category Display
     * @defaultValue `0`
     * @deprecated Effect staves do not exist anymore, effects are now part of the main notation staves. This value has no effect anymore.
     * Use {@link effectBandPaddingBottom} to control the padding after effect bands.
     */
    public effectStaffPaddingTop: number = 0;

    /**
     * The bottom padding applied to effect annotation staffs.
     * @since 1.4.0
     * @category Display
     * @defaultValue `0`
     * @deprecated Effect staves do not exist anymore, effects are now part of the main notation staves. This value has no effect anymore.
     * Use {@link effectBandPaddingBottom} to control the padding after effect bands.
     */
    public effectStaffPaddingBottom: number = 0;

    /**
     * The left padding applied between the left line and the first glyph in the first staff in a system.
     * @since 1.4.0
     * @category Display
     * @defaultValue `6`
     */
    public firstStaffPaddingLeft: number = 6;

    /**
     * The left padding applied between the left line and the first glyph in the following staff in a system.
     * @since 1.4.0
     * @category Display
     * @defaultValue `6`
     */
    public staffPaddingLeft: number = 6;

    /**
     * Clearance applied around each effect band on its staff-facing side:
     * "bottom padding" for top bands (between the band and the staff or
     * the band stacked below it) and "top padding" for bottom bands
     * (mirrored). Also used as the inter-band gap when bands stack on
     * the same side.
     * @since 1.7.0
     * @category Display
     * @defaultValue `5`
     */
    public effectBandPaddingBottom = 5;

    /**
     * The additional padding to apply between the staves of two separate tracks.
     * @since 1.8.0
     * @category Display
     * @defaultValue `5`
     */
    public trackStaffPaddingBetween = 5;

    /**
     * The minimum distance between two staves of a system, from the bottom line of a staff to the top line of the next,
     * in pixels at a scale of 1. The staff paddings count towards this distance, they are not added to it. Staves with
     * fewer than five lines count with the height of their bar lines.
     * @since 1.10.0
     * @category Display
     * @defaultValue `0`
     */
    public minStaffDistance: number = 0;

    /**
     * The additional padding to apply between multiple lyric lines.
     * @since 1.8.0
     * @category Display
     * @defaultValue `5`
     */
    public lyricLinesPaddingBetween = 5;

    /**
     * The mode used to arrange staves and systems.
     * @since 1.3.0
     * @category Display
     * @defaultValue `SystemsLayoutMode.Automatic`
     * @remarks
     * By default alphaTab uses an own (automatic) mode to arrange and scale the bars when
     * putting them into staves. This property allows changing this mode to change the music sheet arrangement.
     *
     * ## Supported File Formats:
     * * Guitar Pro 6-8 {@since 1.3.0}
     * * MusicXML {@since 1.10.0}
     * If you want/need support for more file formats to respect the sizing information feel free to [open a discussion](https://github.com/CoderLine/alphaTab/discussions/new?category=ideas) on GitHub.
     *
     * ## Automatic Mode
     *
     * In the automatic mode alphaTab arranges the bars and staves using its internal mechanisms.
     *
     * For the `page` layout this means it will scale the bars according to the `stretchForce` and available width.
     * Wrapping into new systems (rows) will happen when the row is considered "full".
     *
     * For the `horizontal` layout the `stretchForce` defines the sizing and no wrapping happens at all.
     *
     * ## Model Layout mode
     *
     * File formats like Guitar Pro and MusicXML embed information about the layout in the file and alphaTab can read and use this information.
     * When this mode is enabled, alphaTab will also actively use this information and try to respect it.
     *
     * alphaTab holds following information in the data model and developers can change those values (e.g. by tapping into the `scoreLoaded`) event.
     *
     * **Used when single tracks are rendered:**
     *
     * * `score.tracks[index].systemsLayout` - An array of numbers describing how many bars should be placed within each system (row).
     * * `score.tracks[index].defaultSystemsLayout` - The number of bars to place in a system (row) when no value is defined in the `systemsLayout`.
     * * `score.tracks[index].staves[index].bars[index].displayScale` - The relative size of this bar in the system it is placed. Note that this is not directly a percentage value. e.g. if there are 3 bars and all define scale 1, they are sized evenly.
     * * `score.tracks[index].staves[index].bars[index].displayWidth` - The absolute size of this bar when displayed.
     *
     * **Used when multiple tracks are rendered:**
     *
     * * `score.systemsLayout` - Like the `systemsLayout` on track level.
     * * `score.defaultSystemsLayout` - Like the `defaultSystemsLayout` on track level.
     * * `score.masterBars[index].displayScale` - Like the `displayScale` on bar level.
     * * `score.masterBars[index].displayWidth` - Like the `displayWidth` on bar level.
     *
     * ### Page Layout
     *
     * The page layout uses the `systemsLayout` and `defaultSystemsLayout` to decide how many bars go into a single system (row).
     * Additionally when sizing the bars within the system the `displayScale` is used. As indicated above, the scale is rather a ratio than a percentage value but percentages work also:
     *
     * ![Page Layout](https://alphatab.net/img/reference/property/systems-layout-page-examples.png)
     *
     * The page layout does not use `displayWidth`. The use of absolute widths would break the proper alignments needed for this kind of display.
     *
     * In both modes, prefix and postfix glyphs (clef, key signature, time signature, barlines) are treated as fixed overhead: they keep their
     * natural size and the remaining staff width is distributed across bars by a per-bar weight. This matches the convention used by
     * Guitar Pro, Dorico, Finale, Sibelius and MuseScore. Bars that carry a system-start prefix or a mid-line clef/key/time-signature change
     * are therefore visibly wider than plain bars with the same weight. The weight source depends on the mode:
     *
     * * `Automatic` (default for `page` layout): weights come from the built-in spacing engine (the natural content width of each bar).
     *   `displayScale` on the model is ignored.
     * * `UseModelLayout` (and the `parchment` layout): weights come from `bar.displayScale` / `masterBar.displayScale`. An unset
     *   `displayScale` defaults to `1` and behaves identically to an explicit `1`, matching Guitar Pro (which omits the value when the
     *   author hasn't customized it).
     *
     * The `page` layout applies no forced line breaks (`track.lineBreaks`) in either mode. The `parchment` layout applies them, and it
     * also differs in how it counts the systems, see {@link LayoutMode.Parchment}.
     *
     * ### Horizontal Layout
     *
     * The horizontal layout uses the `displayWidth` to scale the bars to size the bars exactly as specified. This kind of sizing and layout can be useful for usecases like:
     *
     * * Comparing files against each other (top/bottom comparison)
     * * Aligning the playback of multiple files on one screen assuming the same tempo (e.g. one file per track).
     * @deprecated Use the {@link LayoutMode.Parchment} to display a music sheet respecting the systems layout.
     */
    public systemsLayoutMode: SystemsLayoutMode = SystemsLayoutMode.Automatic;

    /**
     * Where in the first system the attribution, the alphaTab logo, is placed.
     * @since 1.10.0
     * @category Display
     * @defaultValue `AttributionPosition.FirstSystemEnd`
     * @remarks
     * The attribution is always placed in the first system, see [Attribution](https://alphatab.net/docs/attribution).
     * It uses space the score reserves anyway (clefs, bar numbers, notes reaching out of the staff). Height it adds to
     * the first system beyond that is taken from the bottom {@link padding}, so the score keeps its height.
     */
    public attributionPosition: AttributionPosition = AttributionPosition.FirstSystemEnd;

    /**
     * On which side of the first system the attribution, the alphaTab logo, is placed.
     * @since 1.10.0
     * @category Display
     * @defaultValue `AttributionSide.Automatic`
     */
    public attributionSide: AttributionSide = AttributionSide.Automatic;

    /**
     * A text shown in front of the attribution, the alphaTab logo, for example `rendered by`.
     * @since 1.10.0
     * @category Display
     * @defaultValue `""`
     * @remarks
     * The label uses the bar number font and the staff line color. A larger font enlarges the logo with it; a
     * smaller one does not shrink it. A line break at the end puts the logo on its own line below the label.
     *
     * The label is cleaned before it is shown: control and text-direction characters are removed, whitespace runs
     * become one space, other line breaks become spaces, and the text is cut to 40 characters.
     */
    public attributionLabel: string = '';
}
