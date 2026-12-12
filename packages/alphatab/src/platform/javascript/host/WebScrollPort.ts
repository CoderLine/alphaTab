import { type PlayerSettings, ScrollMode } from '@coderline/alphatab/PlayerSettings';
import type { IScrollPort } from '@coderline/alphatab/platform/hosted/IScrollPort';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';

/**
 * The scroll viewport of the web host: the element of `player.scrollElement` (CSS pixels).
 * @remarks
 * The element is resolved on first use and kept; `html` and `body` resolve to the document's scrolling element.
 * The content offset is the position of the alphaTab element inside the scrolled content; it is cached until the
 * alphaTab element or the scroll element resize or anything in the document scrolls.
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
    private _offset: Bounds | null = null;
    private _resizeObserver: ResizeObserver | null = null;
    private _animationId: number = 0;
    private _activeAnimations: Map<HTMLElement, number> = new Map<HTMLElement, number>();

    /**
     * @param root The alphaTab element.
     * @param player The current player settings.
     * @param resized Called when the scroll element resized.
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
        let element = this._element;
        if (element === null) {
            element = WebScrollPort.resolveScrollElement(this._root.ownerDocument, this._player().scrollElement);
            this._element = element;
        }
        return element;
    }

    public get viewportWidth(): number {
        return this.element.getBoundingClientRect().width;
    }

    public get viewportHeight(): number {
        return this.element.getBoundingClientRect().height;
    }

    public get scrollX(): number {
        return this.element.scrollLeft;
    }

    public get scrollY(): number {
        return this.element.scrollTop;
    }

    public get contentLeft(): number {
        return this._contentOffset().x;
    }

    public get contentTop(): number {
        return this._contentOffset().y;
    }

    public start(): void {
        this.stop();
        this._resizeObserver = new this._window.ResizeObserver(() => {
            this._offset = null;
            this._resized();
        });
        this._resizeObserver.observe(this.element);
        this._root.ownerDocument.addEventListener('scroll', this._onScroll, { capture: true, passive: true });
    }

    public stop(): void {
        this._activeAnimations.clear();
        this._resizeObserver?.disconnect();
        this._resizeObserver = null;
        this._root.ownerDocument.removeEventListener('scroll', this._onScroll, { capture: true });
        this._offset = null;
    }

    /**
     * Drops the cached content offset, e.g. when the alphaTab element resized.
     */
    public invalidateOffset(): void {
        this._offset = null;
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
     * when `scrollElement` is `null` or the document's own scrolling element.
     */
    public static offsetOf(scrollElement: HTMLElement | null, element: HTMLElement): Bounds {
        const bounds: DOMRect = element.getBoundingClientRect();
        const view = element.ownerDocument.defaultView!;
        let top: number = bounds.top + view.pageYOffset;
        let left: number = bounds.left + view.pageXOffset;
        if (scrollElement) {
            const nodeName: string = scrollElement.nodeName.toLowerCase();
            if (nodeName !== 'html' && nodeName !== 'body') {
                const scrollElementOffset: Bounds = WebScrollPort.offsetOf(null, scrollElement);
                top = top + scrollElement.scrollTop - scrollElementOffset.y;
                left = left + scrollElement.scrollLeft - scrollElementOffset.x;
            }
        }
        return new Bounds(left, top, bounds.width, bounds.height);
    }

    private readonly _onScroll = () => {
        this._offset = null;
    };

    private get _isNativeSmoothScroll(): boolean {
        const player = this._player();
        return player.nativeBrowserSmoothScroll && player.scrollMode !== ScrollMode.Smooth;
    }

    private _contentOffset(): Bounds {
        let offset = this._offset;
        if (offset === null) {
            offset = WebScrollPort.offsetOf(this.element, this._root);
            this._offset = offset;
        }
        return offset;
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
