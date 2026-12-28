import type { SettingsJson } from '@coderline/alphatab/generated/SettingsJson';
import type { Beat } from '@coderline/alphatab/model/Beat';
import type { IUiFacade } from '@coderline/alphatab/platform/IUiFacade';
import type { Settings } from '@coderline/alphatab/Settings';

/**
 * The UI services of an alphaTab API object in the browser, as {@link AlphaTabApi.uiFacade} provides them.
 * @target web
 * @public
 * @since 1.10.0
 */
export interface IBrowserUiFacade extends IUiFacade<SettingsJson | Settings> {
    /**
     * Gets the SVG groups showing the given beat: one per staff kind (standard notation, tablature, ...) it is drawn
     * on, and one for each further number of a beat on numbered staves.
     * @remarks
     * Only parts of the music sheet which are currently shown have elements. With lazy loading
     * ({@link CoreSettings.enableLazyLoading}) the elements are missing before a part scrolls into view, and changes
     * to them are lost when the part is drawn again.
     * @param beat The beat of the loaded score.
     * @returns The elements at the time of the call, empty if the beat is not shown or the render engine is not SVG.
     */
    getBeatElements(beat: Beat): Iterable<Element>;
}
