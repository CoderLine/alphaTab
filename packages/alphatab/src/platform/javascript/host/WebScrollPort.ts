import { type PlayerSettings, ScrollMode } from '@coderline/alphatab/PlayerSettings';
import type { IScrollPort } from '@coderline/alphatab/platform/hosted/IScrollPort';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';

/**
 * The scroll viewport of the web host: the element of `player.scrollElement` (CSS pixels).
 * @remarks
 * The element is resolved on first use and kept until the setting changes; `html` and `body` resolve to the
 * document's scrolling element, whose viewport is the window. The viewport of another element is at most as large as
 * the window: the space the smooth scroll modes add after the score follows the viewport, and would enlarge an
 * element as high or wide as its content without end.
 * The content offset is the position of the alphaTab element inside the scrolled content, measured on every read
 * so layout shifts around the element are followed.
 *
 * Scrolling is a `requestAnimationFrame` tween, or the browser's smooth scrolling when
 * `player.nativeBrowserSmoothScroll` is on outside of {@link ScrollMode.Smooth}. Starting a scroll or
 * {@link stopScrolling} cancels the running tween of the element.
 * @target web
 * @internal
 */
export class WebScrollPort implements IScrollPort {
    private readonly _root: HTMLElement;
    private readonly _window: Window & typeof globalThis;
    private readonly _player: () => PlayerSettings;
    private readonly _resized: () => void;
    private _element: HTMLElement | null = null;
    /** The setting {@link _element} was resolved from. */
    private _scrollElement: string | HTMLElement = '';
    private _resizeObserver: ResizeObserver | null = null;
    private _animationId: number = 0;
    private _activeAnimations: Map<HTMLElement, number> = new Map<HTMLElement, number>();

    /**
     * @param root The alphaTab element.
     * @param player The current player settings.
     * @param resized Called when the scroll element or the window resized.
     */
    public constructor(
        root: HTMLElement,
        window: Window & typeof globalThis,
        player: () => PlayerSettings,
        resized: () => void
    ) {
        this._root = root;
        this._window = window;
        this._player = player;
        this._resized = resized;
    }

    public get element(): HTMLElement {
        const scrollElement = this._player().scrollElement;
        const current = this._element;
        if (current !== null && this._scrollElement === scrollElement) {
            return current;
        }
        const element = WebScrollPort.resolveScrollElement(this._root.ownerDocument, scrollElement);
        this._element = element;
        this._scrollElement = scrollElement;
        if (current !== null) {
            this.stopScrollingElement(current);
            this._resizeObserver?.unobserve(current);
            this._resizeObserver?.observe(element);
        }
        return element;
    }

    public get coordinateScale(): number {
        return 1;
    }

    public get viewportWidth(): number {
        return Math.min(this.element.clientWidth, this._window.innerWidth);
    }

    public get viewportHeight(): number {
        return Math.min(this.element.clientHeight, this._window.innerHeight);
    }

    public get scrollX(): number {
        return this.element.scrollLeft;
    }

    public get scrollY(): number {
        return this.element.scrollTop;
    }

    public get contentLeft(): number {
        return WebScrollPort.offsetOf(this.element, this._root).x;
    }

    public get contentTop(): number {
        return WebScrollPort.offsetOf(this.element, this._root).y;
    }

    public start(): void {
        this.stop();
        this._resizeObserver = new this._window.ResizeObserver(() => {
            this._resized();
        });
        this._resizeObserver.observe(this.element);
        // the box of the page has the height of its content and does not follow the height of the window
        this._window.addEventListener('resize', this._resized);
    }

    public stop(): void {
        this._activeAnimations.clear();
        this._resizeObserver?.disconnect();
        this._resizeObserver = null;
        this._window.removeEventListener('resize', this._resized);
    }

    public scrollToX(offset: number, durationMs: number): void {
        this.scrollElementToX(this.element, offset, durationMs);
    }

    public scrollToY(offset: number, durationMs: number): void {
        this.scrollElementToY(this.element, offset, durationMs);
    }

    public stopScrolling(): void {
        const element = this._element;
        if (element !== null) {
            this.stopScrollingElement(element);
        }
    }

    /**
     * Scrolls `element` horizontally like the scroll element; each element has its own running tween.
     */
    public scrollElementToX(element: HTMLElement, offset: number, durationMs: number): void {
        if (this._isNativeSmoothScroll) {
            element.scrollTo({ left: offset, behavior: 'smooth' });
        } else {
            this._scrollTo(element, element.scrollLeft, offset, durationMs, scroll => {
                element.scrollLeft = scroll;
            });
        }
    }

    /**
     * Scrolls `element` vertically, see {@link scrollElementToX}.
     */
    public scrollElementToY(element: HTMLElement, offset: number, durationMs: number): void {
        if (this._isNativeSmoothScroll) {
            element.scrollTo({ top: offset, behavior: 'smooth' });
        } else {
            this._scrollTo(element, element.scrollTop, offset, durationMs, scroll => {
                element.scrollTop = scroll;
            });
        }
    }

    /**
     * Cancels the running tween of `element`.
     */
    public stopScrollingElement(element: HTMLElement): void {
        this._activeAnimations.delete(element);
    }

    /**
     * The element scrolling for a `player.scrollElement` value.
     */
    public static resolveScrollElement(document: Document, scrollElement: string | HTMLElement): HTMLElement {
        let element: HTMLElement =
            typeof scrollElement === 'string' ? (document.querySelector(scrollElement) as HTMLElement) : scrollElement;
        const nodeName: string = element.nodeName.toLowerCase();
        if (nodeName === 'html' || nodeName === 'body') {
            // https://github.com/CoderLine/alphaTab/issues/205
            // https://github.com/CoderLine/alphaTab/issues/354
            // https://dev.opera.com/articles/fixing-the-scrolltop-bug/
            if ('scrollingElement' in document) {
                element = document.scrollingElement as HTMLElement;
            } else {
                const legacy = document as Document;
                const userAgent = legacy.defaultView!.navigator.userAgent;
                element = userAgent.indexOf('WebKit') !== -1 ? legacy.body : legacy.documentElement;
            }
        }
        return element;
    }

    /**
     * The position of `element` in the coordinates of the content scrolled by `scrollElement`, or of the page
     * when `scrollElement` is `null` or the document's own scrolling element. The content of an element scrolling
     * itself starts at the origin.
     */
    public static offsetOf(scrollElement: HTMLElement | null, element: HTMLElement): Bounds {
        const bounds: DOMRect = element.getBoundingClientRect();
        if (scrollElement === element) {
            return new Bounds(0, 0, bounds.width, bounds.height);
        }
        const document = element.ownerDocument;
        if (scrollElement && scrollElement !== document.scrollingElement) {
            // client rects contain the transforms and the zoom of the scroll element, its scroll offsets do not
            const view: DOMRect = scrollElement.getBoundingClientRect();
            const x = (bounds.left - view.left) / WebScrollPort._scaleOf(view.width, scrollElement.offsetWidth);
            const y = (bounds.top - view.top) / WebScrollPort._scaleOf(view.height, scrollElement.offsetHeight);
            return new Bounds(
                x - scrollElement.clientLeft + scrollElement.scrollLeft,
                y - scrollElement.clientTop + scrollElement.scrollTop,
                bounds.width,
                bounds.height
            );
        }
        const window = document.defaultView!;
        return new Bounds(
            bounds.left + window.pageXOffset,
            bounds.top + window.pageYOffset,
            bounds.width,
            bounds.height
        );
    }

    /**
     * The scale of an element from its size in the window and its layout size, which browsers round.
     */
    private static _scaleOf(shown: number, laidOut: number): number {
        return Math.abs(shown - laidOut) < 1 ? 1 : shown / laidOut;
    }

    private get _isNativeSmoothScroll(): boolean {
        const player = this._player();
        return player.nativeBrowserSmoothScroll && player.scrollMode !== ScrollMode.Smooth;
    }

    private _scrollTo(
        element: HTMLElement,
        startScroll: number,
        endScroll: number,
        durationMs: number,
        setValue: (scroll: number) => void
    ): void {
        const animations = this._activeAnimations;
        animations.delete(element);
        if (durationMs === 0) {
            setValue(endScroll);
            return;
        }

        const animationId = this._animationId++;
        animations.set(element, animationId);
        const diff: number = endScroll - startScroll;
        const window = this._window;
        let start: number = 0;
        const step = (time: number) => {
            if (animations.get(element) !== animationId) {
                return;
            }
            if (start === 0) {
                start = time;
            }
            const elapsed = time - start;
            const percent = Math.min(elapsed / durationMs, 1);
            setValue((startScroll + diff * percent) | 0);
            if (elapsed < durationMs) {
                window.requestAnimationFrame(step);
            } else {
                animations.delete(element);
            }
        };
        window.requestAnimationFrame(step);
    }
}
