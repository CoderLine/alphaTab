import type { SettingsJson } from '@coderline/alphatab/generated/SettingsJson';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { Cursors } from '@coderline/alphatab/platform/Cursors';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import { BrowserPlatformFacade } from '@coderline/alphatab/platform/javascript/BrowserPlatformFacade';
import {
    HtmlElementContainer,
    type IHtmlElementContainer
} from '@coderline/alphatab/platform/javascript/HtmlElementContainer';
import type { IBrowserUiFacade } from '@coderline/alphatab/platform/javascript/IBrowserUiFacade';
import { WebScrollPort } from '@coderline/alphatab/platform/javascript/host/WebScrollPort';
import { PlatformBinding, type PlatformBindingBase } from '@coderline/alphatab/platform/shim/PlatformBinding';
import { CursorModelContainer, CursorModelContainerKind } from '@coderline/alphatab/platform/shim/SurfaceContainers';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import type { Settings } from '@coderline/alphatab/Settings';

/**
 * A cursor container of a custom cursor handler in the browser: it writes the cursor model like on the other
 * platforms, and its `element` is the DOM node the web host paints the part into.
 * @target web
 * @internal
 */
class BrowserCursorContainer extends CursorModelContainer implements IHtmlElementContainer {
    private readonly _element: () => HTMLElement | null;

    public constructor(
        binding: PlatformBindingBase,
        kind: CursorModelContainerKind,
        element: () => HTMLElement | null
    ) {
        super(binding, kind);
        this._element = element;
    }

    /**
     * The element painted for this part; it is replaced each time the cursors are shown.
     */
    public get element(): HTMLElement {
        return this._element()!;
    }
}

/**
 * The UI facade of the web API object: the {@link BrowserPlatformFacade} of the element, and the legacy view members
 * over the DOM elements of its host.
 * @remarks
 * The scroll members accept any element like before 1.10; the scroll element of the host shares its tween with
 * the scrolling of the API object.
 * @target web
 * @internal
 */
export class BrowserUiFacade extends PlatformBinding<SettingsJson | Settings> implements IBrowserUiFacade {
    public readonly browser: BrowserPlatformFacade;
    private _scrollContainer: HtmlElementContainer | null = null;

    public constructor(rootElement: HTMLElement) {
        const browser = new BrowserPlatformFacade(rootElement);
        super(browser, raw => browser.convertSettings(raw));
        this.browser = browser;
    }

    public getBeatElements(beat: Beat): Iterable<Element> {
        const index = this.surface.renderSurface.shownIndexOf(beat.voice.bar.index);
        return index >= 0 ? this.browser.host.painter.elementsOf(index, BeatContainerGlyph.getGroupId(beat)) : [];
    }

    public override getScrollContainer(): IContainer {
        const element = this.browser.host.port.element;
        let container = this._scrollContainer;
        if (container?.element !== element) {
            container = new HtmlElementContainer(element);
            this._scrollContainer = container;
        }
        return container;
    }

    public override getOffset(scrollElement: IContainer | null, container: IContainer): Bounds {
        return WebScrollPort.offsetOf(
            scrollElement ? (scrollElement as HtmlElementContainer).element : null,
            (container as HtmlElementContainer).element
        );
    }

    public override scrollToY(scrollElement: IContainer, offset: number, speed: number): void {
        this.browser.host.port.scrollElementToY((scrollElement as HtmlElementContainer).element, offset, speed);
    }

    public override scrollToX(scrollElement: IContainer, offset: number, speed: number): void {
        this.browser.host.port.scrollElementToX((scrollElement as HtmlElementContainer).element, offset, speed);
    }

    public override stopScrolling(scrollElement: IContainer): void {
        this.browser.host.port.stopScrollingElement((scrollElement as HtmlElementContainer).element);
    }

    protected override createRootContainer(): IContainer {
        return new HtmlElementContainer(this.browser.rootElement);
    }

    protected override createCanvasContainer(): IContainer {
        return new HtmlElementContainer(this.browser.host.surfaceElement);
    }

    protected override createCursors(): Cursors {
        const painter = this.browser.host.cursors;
        return new Cursors(
            new BrowserCursorContainer(this, CursorModelContainerKind.CursorWrapper, () => painter.cursorWrapper),
            new BrowserCursorContainer(this, CursorModelContainerKind.BarCursor, () => painter.barCursor),
            new BrowserCursorContainer(this, CursorModelContainerKind.BeatCursor, () => painter.beatCursor),
            new BrowserCursorContainer(this, CursorModelContainerKind.SelectionWrapper, () => painter.selectionWrapper)
        );
    }
}
