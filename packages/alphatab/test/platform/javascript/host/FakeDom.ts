/** @target web */
import { Environment } from '@coderline/alphatab/Environment';

/**
 * A minimal DOM for the web host tests: elements with logged inline styles, child lists, classes, listeners and
 * geometry, and a window with hand-driven observers, animation frames and media queries.
 */

/**
 * The inline style of a fake element. Writes are logged as `property=value`; an empty value removes the property.
 */
export type FakeStyle = Record<string, string>;

function createStyle(log: string[], values: Map<string, string>): FakeStyle {
    const proxy = new Proxy({} as FakeStyle, {
        get(_target, property) {
            if (property === 'setProperty') {
                return (name: string, value: string) => {
                    proxy[name] = value;
                };
            }
            return values.get(property as string) ?? '';
        },
        set(_target, property, value) {
            log.push(`${String(property)}=${value}`);
            if (value === '') {
                values.delete(property as string);
            } else {
                values.set(property as string, String(value));
            }
            return true;
        }
    });
    return proxy;
}

type Listener = (e: any) => void;

class ListenerList {
    private _entries: { type: string; listener: Listener; capture: boolean }[] = [];

    public add(type: string, listener: Listener, options?: boolean | AddEventListenerOptions): void {
        const capture = typeof options === 'boolean' ? options : !!options?.capture;
        if (!this._entries.some(e => e.type === type && e.listener === listener && e.capture === capture)) {
            this._entries.push({ type, listener, capture });
        }
    }

    public remove(type: string, listener: Listener, options?: boolean | EventListenerOptions): void {
        const capture = typeof options === 'boolean' ? options : !!options?.capture;
        this._entries = this._entries.filter(
            e => !(e.type === type && e.listener === listener && e.capture === capture)
        );
    }

    public count(type: string): number {
        return this._entries.filter(e => e.type === type).length;
    }

    public fire(type: string, e: unknown): void {
        for (const entry of this._entries.slice()) {
            // a listener removed by an earlier one does not run
            if (entry.type === type && this._entries.includes(entry)) {
                entry.listener(e);
            }
        }
    }
}

export class FakeNode {
    public parentNode: FakeElement | null = null;
    public readonly ownerDocument: FakeDocument;
    public readonly nodeType: number;
    public readonly nodeName: string;

    public constructor(ownerDocument: FakeDocument, nodeType: number, nodeName: string) {
        this.ownerDocument = ownerDocument;
        this.nodeType = nodeType;
        this.nodeName = nodeName;
    }

    public remove(): void {
        this.parentNode?.removeChild(this);
    }

    public getRootNode(): FakeNode | FakeDocument {
        const parent = this.parentNode;
        if (parent !== null) {
            return parent.getRootNode();
        }
        return this === (this.ownerDocument.documentElement as FakeNode) ? this.ownerDocument : this;
    }
}

export class FakeElement extends FakeNode {
    public id: string = '';
    public readonly styleLog: string[] = [];
    public readonly styleValues: Map<string, string> = new Map<string, string>();
    public readonly style: FakeStyle = createStyle(this.styleLog, this.styleValues);
    public readonly classes: string[] = [];
    public readonly listeners: ListenerList = new ListenerList();
    public nodes: FakeNode[] = [];
    /**
     * The markup this element was parsed from, for elements created by `innerHTML`.
     */
    public markup: string = '';
    public rect = { left: 0, top: 0, width: 0, height: 0 };
    public offsetWidth: number = 0;
    public offsetHeight: number = 0;
    public scrollTop: number = 0;
    public scrollLeft: number = 0;
    public clientTop: number = 0;
    public clientLeft: number = 0;
    public clientWidth: number = 0;
    public clientHeight: number = 0;
    /** The last positions {@link scrollBy} reaches. */
    public maxScrollLeft: number = 0;
    public maxScrollTop: number = 0;
    public scrollToCalls: ScrollToOptions[] = [];
    public capturedPointers: number[] = [];

    public constructor(ownerDocument: FakeDocument, tagName: string, nodeType: number = 1) {
        super(ownerDocument, nodeType, tagName.toUpperCase());
    }

    /** Copies the tag and the id. */
    public cloneNode(): FakeElement {
        const clone = new FakeElement(this.ownerDocument, this.nodeName);
        clone.id = this.id;
        return clone;
    }

    public get classList() {
        const classes = this.classes;
        return {
            add: (...names: string[]) => {
                for (const n of names) {
                    if (!classes.includes(n)) {
                        classes.push(n);
                    }
                }
            },
            remove: (name: string) => {
                const i = classes.indexOf(name);
                if (i >= 0) {
                    classes.splice(i, 1);
                }
            },
            contains: (name: string) => classes.includes(name)
        };
    }

    public get childNodes() {
        const list = this.nodes.slice() as FakeNode[] & { item(i: number): FakeNode };
        list.item = (i: number) => list[i];
        return list;
    }

    public get children(): FakeElement[] {
        return this.nodes.filter(n => n instanceof FakeElement) as FakeElement[];
    }

    public get childElementCount(): number {
        return this.children.length;
    }

    public get firstChild(): FakeNode | null {
        return this.nodes.length > 0 ? this.nodes[0] : null;
    }

    public get lastChild(): FakeNode | null {
        return this.nodes.length > 0 ? this.nodes[this.nodes.length - 1] : null;
    }

    public get lastElementChild(): FakeElement | null {
        const c = this.children;
        return c.length > 0 ? c[c.length - 1] : null;
    }

    public appendChild(node: FakeNode): FakeNode {
        return this.insertBefore(node, null);
    }

    public insertBefore(node: FakeNode, reference: FakeNode | null): FakeNode {
        node.remove();
        const index = reference === null ? this.nodes.length : this.nodes.indexOf(reference);
        this.nodes.splice(index, 0, node);
        node.parentNode = this;
        return node;
    }

    public removeChild(node: FakeNode): FakeNode {
        const i = this.nodes.indexOf(node);
        if (i >= 0) {
            this.nodes.splice(i, 1);
            node.parentNode = null;
        }
        return node;
    }

    public replaceChildren(...nodes: FakeNode[]): void {
        for (const n of this.nodes) {
            n.parentNode = null;
        }
        this.nodes = [];
        for (const n of nodes) {
            this.appendChild(n);
        }
    }

    public set textContent(_value: string) {
        this.replaceChildren();
    }

    public set innerText(_value: string) {
        this.replaceChildren();
    }

    /**
     * Parses `<svg …>` markup into one svg element whose children are the elements with a `class` attribute.
     */
    public set innerHTML(value: string) {
        const svg = new FakeElement(this.ownerDocument, 'svg');
        svg.markup = value;
        for (const m of value.matchAll(/class="([^"]*)"/g)) {
            const g = new FakeElement(this.ownerDocument, 'g');
            g.classList.add(...m[1].split(' '));
            svg.appendChild(g);
        }
        this.replaceChildren(svg);
    }

    public getElementsByClassName(name: string) {
        const found = this.querySelectorAll(`.${name}`);
        return { length: found.length, item: (i: number) => found[i] };
    }

    public querySelector(_selector: string): FakeElement | null {
        return null;
    }

    /** Supports a single class selector. */
    public querySelectorAll(selector: string): FakeElement[] {
        const found: FakeElement[] = [];
        for (const c of this.children) {
            if (c.classes.includes(selector.substring(1))) {
                found.push(c);
            }
            found.push(...c.querySelectorAll(selector));
        }
        return found;
    }

    public getBoundingClientRect() {
        return { ...this.rect, x: this.rect.left, y: this.rect.top };
    }

    public getClientRects() {
        return this.offsetWidth || this.offsetHeight ? [this.getBoundingClientRect()] : [];
    }

    public scrollTo(options: ScrollToOptions): void {
        this.scrollToCalls.push(options);
    }

    public scrollBy(options: ScrollToOptions): void {
        this.scrollLeft = Math.max(0, Math.min(this.maxScrollLeft, this.scrollLeft + options.left!));
        this.scrollTop = Math.max(0, Math.min(this.maxScrollTop, this.scrollTop + options.top!));
    }

    public setPointerCapture(pointerId: number): void {
        this.capturedPointers.push(pointerId);
    }

    public addEventListener(type: string, listener: Listener, options?: boolean | AddEventListenerOptions): void {
        this.listeners.add(type, listener, options);
    }

    public removeEventListener(type: string, listener: Listener, options?: boolean | EventListenerOptions): void {
        this.listeners.remove(type, listener, options);
    }
}

export class FakeShadowRoot extends FakeElement {
    public readonly selectors: Map<string, FakeElement> = new Map<string, FakeElement>();

    public constructor(ownerDocument: FakeDocument) {
        super(ownerDocument, '#document-fragment', 11);
    }

    public override querySelector(selector: string): FakeElement | null {
        return this.selectors.get(selector) ?? null;
    }
}

export class FakeDocument {
    public readonly nodeType: number = 9;
    public readonly defaultView: FakeWindow;
    public readonly documentElement: FakeElement;
    public readonly body: FakeElement;
    public readonly head: FakeElement;
    public scrollingElement: FakeElement | null;
    public readonly listeners: ListenerList = new ListenerList();
    public readonly selectors: Map<string, FakeElement> = new Map<string, FakeElement>();

    public constructor(window: FakeWindow) {
        this.defaultView = window;
        this.documentElement = new FakeElement(this, 'html');
        this.head = new FakeElement(this, 'head');
        this.body = new FakeElement(this, 'body');
        this.documentElement.appendChild(this.head);
        this.documentElement.appendChild(this.body);
        this.scrollingElement = this.documentElement;
        this.selectors.set('html,body', this.documentElement);
    }

    public createElement(tagName: string): FakeElement {
        return new FakeElement(this, tagName);
    }

    /** Finds the elements of the head. */
    public getElementById(id: string): FakeElement | null {
        return this.head.children.find(e => e.id === id) ?? null;
    }

    public getElementsByTagName(_name: 'head') {
        return { item: () => this.head };
    }

    /** Supports a list of ids, for the elements of the head. */
    public querySelectorAll(selector: string): FakeElement[] {
        const ids = selector.split(',');
        return this.head.children.filter(e => ids.includes(`#${e.id}`));
    }

    public querySelector(selector: string): FakeElement | null {
        return this.selectors.get(selector) ?? null;
    }

    public addEventListener(type: string, listener: Listener, options?: boolean | AddEventListenerOptions): void {
        this.listeners.add(type, listener, options);
    }

    public removeEventListener(type: string, listener: Listener, options?: boolean | EventListenerOptions): void {
        this.listeners.remove(type, listener, options);
    }

    /**
     * Dispatches a mouse event at `target`: the document listeners (capture) first, then the target's.
     */
    public fireMouse(target: FakeElement | null, type: string, init: Partial<FakeMouseEvent>): FakeMouseEvent {
        const e = new FakeMouseEvent(type, init);
        this.listeners.fire(type, e);
        target?.listeners.fire(type, e);
        return e;
    }

    /**
     * Dispatches the event of a finger at `target`: the document listeners (capture) first, then the ones of the
     * target and its ancestors.
     */
    public fireTouch(target: FakeElement, type: string, init: Partial<FakePointerEvent> = {}): FakePointerEvent {
        const e = new FakePointerEvent(type, target, init);
        if (type !== 'contextmenu') {
            this.listeners.fire(type, e);
        }
        for (let node: FakeElement | null = target; node; node = node.parentNode) {
            node.listeners.fire(type, e);
        }
        if (type === 'contextmenu') {
            this.listeners.fire(type, e);
        }
        return e;
    }
}

export class FakeMouseEvent {
    public readonly type: string;
    public button: number = 0;
    public buttons: number = 0;
    public clientX: number = 0;
    public clientY: number = 0;
    public defaultPrevented: boolean = false;

    public constructor(type: string, init: Partial<FakeMouseEvent>) {
        this.type = type;
        Object.assign(this, init);
    }

    public preventDefault(): void {
        this.defaultPrevented = true;
    }
}

export class FakePointerEvent extends FakeMouseEvent {
    public readonly target: FakeElement;
    public pointerType: string = 'touch';
    public pointerId: number = 1;
    public isPrimary: boolean = true;

    public constructor(type: string, target: FakeElement, init: Partial<FakePointerEvent>) {
        super(type, init);
        this.target = target;
        Object.assign(this, init);
    }
}

export class FakeIntersectionObserver {
    public readonly callback: (entries: unknown[]) => void;
    public readonly options: IntersectionObserverInit | undefined;
    public readonly targets: FakeElement[] = [];
    public isDisconnected: boolean = false;

    public constructor(callback: (entries: unknown[]) => void, options?: IntersectionObserverInit) {
        this.callback = callback;
        this.options = options;
    }

    public observe(target: FakeElement): void {
        if (!this.targets.includes(target)) {
            this.targets.push(target);
        }
    }

    public unobserve(target: FakeElement): void {
        const i = this.targets.indexOf(target);
        if (i >= 0) {
            this.targets.splice(i, 1);
        }
    }

    public disconnect(): void {
        this.targets.splice(0, this.targets.length);
        this.isDisconnected = true;
    }

    public report(target: FakeElement, isIntersecting: boolean, rootWidth: number = 0, rootHeight: number = 0): void {
        this.callback([
            {
                target,
                isIntersecting,
                rootBounds: rootWidth > 0 ? { width: rootWidth, height: rootHeight } : null
            }
        ]);
    }
}

export class FakeResizeObserver {
    /** Reports a size, with the given width of the content box. */
    public readonly callback: (contentWidth?: number) => void;
    public readonly targets: FakeElement[] = [];

    public constructor(callback: (entries: unknown[]) => void) {
        this.callback = (contentWidth = 0) => callback([{ contentRect: { width: contentWidth } }]);
    }

    public observe(target: FakeElement): void {
        this.targets.push(target);
    }

    public unobserve(target: FakeElement): void {
        const i = this.targets.indexOf(target);
        if (i >= 0) {
            this.targets.splice(i, 1);
        }
    }

    public disconnect(): void {
        this.targets.splice(0, this.targets.length);
    }
}

export class FakeMediaQueryList {
    public readonly media: string;
    public listeners: Listener[] = [];

    public constructor(media: string) {
        this.media = media;
    }

    public addEventListener(_type: string, listener: Listener): void {
        this.listeners.push(listener);
    }

    public removeEventListener(_type: string, listener: Listener): void {
        this.listeners = this.listeners.filter(l => l !== listener);
    }

    public fire(): void {
        for (const l of this.listeners.slice()) {
            l({ matches: false });
        }
    }
}

export class FakeWindow {
    public readonly document: FakeDocument;
    public devicePixelRatio: number = 1;
    public pageXOffset: number = 0;
    public pageYOffset: number = 0;
    public innerWidth: number = 1000;
    public innerHeight: number = 600;
    /** The pending timeouts by id. */
    public readonly timeouts: Map<number, { callback: () => void; delay: number }> = new Map<
        number,
        { callback: () => void; delay: number }
    >();
    private _timeoutId: number = 0;
    public readonly navigator = { userAgent: 'Fake' };
    public readonly listeners: ListenerList = new ListenerList();
    public frames: ((time: number) => void)[] = [];
    private _firstFrameId: number = 1;
    public readonly intersectionObservers: FakeIntersectionObserver[] = [];
    public readonly resizeObservers: FakeResizeObserver[] = [];
    public readonly mediaQueries: FakeMediaQueryList[] = [];
    // biome-ignore lint/style/useNamingConvention: the constructor name of the DOM global
    public readonly IntersectionObserver: new (
        callback: (entries: unknown[]) => void,
        options?: IntersectionObserverInit
    ) => FakeIntersectionObserver;
    // biome-ignore lint/style/useNamingConvention: the constructor name of the DOM global
    public readonly ResizeObserver: new (
        callback: (entries: unknown[]) => void
    ) => FakeResizeObserver;

    public constructor() {
        this.document = new FakeDocument(this);
        const window = this;
        this.IntersectionObserver = class extends FakeIntersectionObserver {
            public constructor(callback: (entries: unknown[]) => void, options?: IntersectionObserverInit) {
                super(callback, options);
                window.intersectionObservers.push(this);
            }
        };
        this.ResizeObserver = class extends FakeResizeObserver {
            public constructor(callback: (entries: unknown[]) => void) {
                super(callback);
                window.resizeObservers.push(this);
            }
        };
    }

    public addEventListener(type: string, listener: Listener): void {
        this.listeners.add(type, listener);
    }

    public removeEventListener(type: string, listener: Listener): void {
        this.listeners.remove(type, listener);
    }

    public requestAnimationFrame(callback: (time: number) => void): number {
        this.frames.push(callback);
        return this._firstFrameId + this.frames.length - 1;
    }

    public cancelAnimationFrame(id: number): void {
        if (id >= this._firstFrameId) {
            this.frames[id - this._firstFrameId] = () => {};
        }
    }

    public setTimeout(callback: () => void, delay: number): number {
        this._timeoutId++;
        this.timeouts.set(this._timeoutId, { callback, delay });
        return this._timeoutId;
    }

    public clearTimeout(id: number): void {
        this.timeouts.delete(id);
    }

    /**
     * Runs the pending timeouts whose delay is at most `elapsed`.
     */
    public runTimeouts(elapsed: number): void {
        for (const [id, timeout] of Array.from(this.timeouts)) {
            if (timeout.delay <= elapsed) {
                this.timeouts.delete(id);
                timeout.callback();
            }
        }
    }

    /**
     * Runs the callbacks requested before this call.
     */
    public runFrame(time: number): void {
        const frames = this.frames;
        this._firstFrameId += frames.length;
        this.frames = [];
        for (const f of frames) {
            f(time);
        }
    }

    /** The computed style is the inline style. */
    public getComputedStyle(element: FakeElement): FakeStyle {
        return element.style;
    }

    public matchMedia(media: string): FakeMediaQueryList {
        const query = new FakeMediaQueryList(media);
        this.mediaQueries.push(query);
        return query;
    }

    /**
     * The observer watching `target`, created last.
     */
    public intersectionObserverOf(target: FakeElement): FakeIntersectionObserver {
        for (let i = this.intersectionObservers.length - 1; i >= 0; i--) {
            if (this.intersectionObservers[i].targets.includes(target)) {
                return this.intersectionObservers[i];
            }
        }
        throw new Error('not observed');
    }

    public resizeObserverOf(target: FakeElement): FakeResizeObserver {
        for (let i = this.resizeObservers.length - 1; i >= 0; i--) {
            if (this.resizeObservers[i].targets.includes(target)) {
                return this.resizeObservers[i];
            }
        }
        throw new Error('not observed');
    }
}

/**
 * The structure of an element as text: tag, classes, inline styles in their first-write order, markup of parsed
 * elements and the children.
 */
export function describeDom(node: FakeNode, indent: string = ''): string {
    if (!(node instanceof FakeElement)) {
        return `${indent}#text\n`;
    }
    const styles = Array.from(node.styleValues.entries())
        .map(e => `${e[0]}:${e[1]}`)
        .join(';');
    let line = `${indent}${node.nodeName.toLowerCase()}`;
    if (node.classes.length > 0) {
        line += `.${node.classes.join('.')}`;
    }
    if (styles) {
        line += ` [${styles}]`;
    }
    if (node.markup) {
        line += ` ${node.markup}`;
    }
    let result = `${line}\n`;
    for (const c of node.nodes) {
        result += describeDom(c, `${indent}  `);
    }
    return result;
}

/**
 * Runs `action` with `document` and `window` set to the fake globals, for code that reads the globals.
 */
export function withGlobals<T>(window: FakeWindow, action: () => T): T {
    const g = Environment.globalThis as Record<string, unknown>;
    const previousDocument = g.document;
    const previousWindow = g.window;
    g.document = window.document;
    g.window = window;
    try {
        return action();
    } finally {
        if (previousDocument === undefined) {
            delete g.document;
        } else {
            g.document = previousDocument;
        }
        if (previousWindow === undefined) {
            delete g.window;
        } else {
            g.window = previousWindow;
        }
    }
}
