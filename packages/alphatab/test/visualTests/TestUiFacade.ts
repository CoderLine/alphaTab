import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Score } from '@coderline/alphatab/model/Score';
import { Cursors } from '@coderline/alphatab/platform/Cursors';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { IMouseEventArgs } from '@coderline/alphatab/platform/IMouseEventArgs';
import type { IUiFacade } from '@coderline/alphatab/platform/IUiFacade';
import type { IScoreRenderer } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import { Settings } from '@coderline/alphatab/Settings';
import { ExternalMediaSynthOutput } from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { InProcessSynthOutputFactory } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';

/**
 * @internal
 */
class TestUiContainer implements IContainer {
    private _width: number = 0;
    private _height: number = 0;

    public childNodes: TestUiContainer[] = [];

    public scrollTop: number = 0;
    public scrollLeft: number = 0;
    public left: number = 0;
    public top: number = 0;

    public get width(): number {
        return this._width;
    }

    public set width(value: number) {
        if (value !== this._width) {
            this._width = value;
            (this.resize as EventEmitter).trigger();
        }
    }

    public get height(): number {
        return this._height;
    }

    public set height(value: number) {
        if (value !== this._height) {
            this._height = value;
            (this.resize as EventEmitter).trigger();
        }
    }

    public layoutResultId: string = '';
    public body: unknown = null;
    public readonly isVisible: boolean = true;

    public get childElementCount(): number {
        return this.childNodes.length;
    }

    public get lastChild(): TestUiContainer | undefined {
        return this.childNodes.length > 0 ? this.childNodes[this.childNodes.length - 1] : undefined;
    }

    public removeChild(child: TestUiContainer) {
        this.childNodes = this.childNodes.filter(i => i !== child);
    }

    public appendChild(child: IContainer) {
        this.childNodes.push(child as TestUiContainer);
    }

    public stopAnimation() {}

    protected lastBounds: Bounds = new Bounds();

    public setBounds(x: number, y: number, w: number, h: number): void {
        if (Number.isNaN(x)) {
            x = this.lastBounds.x;
        }
        if (Number.isNaN(y)) {
            y = this.lastBounds.y;
        }
        if (Number.isNaN(w)) {
            w = this.lastBounds.w;
        }
        if (Number.isNaN(h)) {
            h = this.lastBounds.h;
        }
        this.left = x;
        this.top = y;
        this.width = w;
        this.height = h;
    }

    public transitionToX(_duration: number, x: number): void {
        this.setBounds(x, Number.NaN, Number.NaN, Number.NaN);
    }

    public clear(): void {
        this.childNodes = [];
    }

    public resize: IEventEmitter = new EventEmitter();

    public mouseDown: IEventEmitterOfT<IMouseEventArgs> = new EventEmitterOfT<IMouseEventArgs>();
    public mouseMove: IEventEmitterOfT<IMouseEventArgs> = new EventEmitterOfT<IMouseEventArgs>();
    public mouseUp: IEventEmitterOfT<IMouseEventArgs> = new EventEmitterOfT<IMouseEventArgs>();
}

/**
 * A UI facade without a DOM: the players and audio exporters run their synthesis workers
 * in process ({@link InProcessSynthOutputFactory}).
 * @internal
 */
export class TestUiFacade implements IUiFacade<unknown> {
    public readonly rootContainer: IContainer;
    /** Creates the synthesis workers of the players and exporters of this facade. */
    public readonly synthOutputs: InProcessSynthOutputFactory = new InProcessSynthOutputFactory();
    /** The media the backing-track player follows; without it the facade creates no backing-track player. */
    public backingTrackOutput: IBackingTrackSynthOutput | null = null;
    /** Creates the synthesizer and external-media players instead of the facade when set. */
    public createCustomPlayer: (() => IAlphaSynth) | null = null;
    /** The number of audio exporters created by {@link createWorkerAudioExporter}. */
    public workerAudioExporters: number = 0;
    public readonly areWorkersSupported: boolean;
    public readonly canRender: boolean;
    public readonly resizeThrottle: number;

    private _resultIdToElementLookup: Map<string, TestUiContainer> = new Map<string, TestUiContainer>();
    private _api!: AlphaTabApiBase<unknown>;
    private _totalResultCount: number = 0;

    public constructor() {
        this.rootContainer = new TestUiContainer();
        this.areWorkersSupported = false;
        this.canRender = true;
        this.resizeThrottle = 10;
    }

    public stopScrolling(_scrollElement: IContainer): void {}

    /** The overflow of the last {@link setCanvasOverflow} call, -1 before the first call. */
    public canvasOverflow: number = -1;
    /** The axis of the last {@link setCanvasOverflow} call. */
    public canvasOverflowIsVertical: boolean = false;

    public setCanvasOverflow(_canvasElement: IContainer, overflow: number, isVertical: boolean): void {
        this.canvasOverflow = overflow;
        this.canvasOverflowIsVertical = isVertical;
    }

    public initialize(api: AlphaTabApiBase<unknown>, raw: unknown): void {
        this._api = api;
        let settings: Settings;
        if (raw instanceof Settings) {
            settings = raw;
        } else {
            settings = new Settings();
        }
        api.settings = settings;
    }

    public destroy(): void {}

    public createCanvasElement(): IContainer {
        return new TestUiContainer();
    }

    public triggerEvent(
        _container: IContainer,
        _eventName: string,
        _details: unknown,
        _originalEvent?: IMouseEventArgs
    ): void {
        // nothing to do
    }

    public initialRender(): void {
        this._api.renderer.preRender.on((_: boolean) => {
            this._totalResultCount = 0;
            this._resultIdToElementLookup.clear();
        });

        // rendering was possibly delayed due to invisible element
        // in this case we need the correct width for autosize
        this._api.renderer.width = this.rootContainer.width | 0;
        this._api.renderer.updateSettings(this._api.settings);
    }

    public beginAppendRenderResults(renderResult: RenderFinishedEventArgs | null): void {
        const canvasElement: TestUiContainer = this._api.canvasElement as TestUiContainer;

        // null result indicates that the rendering finished
        if (!renderResult) {
            // so we remove elements that might be from a previous render session
            while (canvasElement.childElementCount > this._totalResultCount) {
                canvasElement.removeChild(canvasElement.lastChild!);
            }
        } else {
            let placeholder: TestUiContainer;
            if (this._totalResultCount < canvasElement.childElementCount) {
                placeholder = canvasElement.childNodes[this._totalResultCount];
            } else {
                placeholder = new TestUiContainer();
                canvasElement.appendChild(placeholder);
            }
            placeholder.left = renderResult.x;
            placeholder.top = renderResult.y;
            placeholder.width = renderResult.width;
            placeholder.height = renderResult.height;
            placeholder.layoutResultId = renderResult.id;

            this._api.renderer.renderResult(renderResult.id);

            this._totalResultCount++;
        }
    }

    public beginUpdateRenderResults(renderResult: RenderFinishedEventArgs): void {
        if (!this._resultIdToElementLookup.has(renderResult.id)) {
            return;
        }

        const placeholder = this._resultIdToElementLookup.get(renderResult.id)!;
        placeholder.body = renderResult.renderResult;
    }

    public createWorkerRenderer(): IScoreRenderer {
        throw new Error('Not supported');
    }

    public createWorkerAudioExporter(synth: IAlphaSynth | null): IAudioExporterWorker {
        this.workerAudioExporters++;
        return SynthPlayerFactory.createAudioExporter(this.synthOutputs, synth);
    }

    public createWorkerPlayer(): IAlphaSynth | null {
        const createCustomPlayer = this.createCustomPlayer;
        if (createCustomPlayer) {
            return createCustomPlayer();
        }
        return SynthPlayerFactory.createPlayer(this.synthOutputs, this._api.settings);
    }

    private _cursors?: Cursors;
    public createCursors(): Cursors | null {
        this._cursors =
            this._cursors ??
            new Cursors(new TestUiContainer(), new TestUiContainer(), new TestUiContainer(), new TestUiContainer());
        return this._cursors;
    }

    public destroyCursors(): void {}

    public beginInvoke(action: () => void): void {
        setImmediate(action);
    }

    public removeHighlights(): void {}

    public highlightElements(_groupId: string, _masterBarIndex: number): void {}

    public createSelectionElement(): IContainer | null {
        return new TestUiContainer();
    }

    public getScrollContainer(): IContainer {
        return this.rootContainer;
    }

    public getOffset(scrollContainer: IContainer | null, container: IContainer): Bounds {
        const element = container as TestUiContainer;

        // the positions of these containers stay the same while scrolling: the offset within the
        // scrolled content is the distance to the scroll container
        let top: number = element.top;
        let left: number = element.left;
        if (scrollContainer) {
            const scrollElementOffset = this.getOffset(null, scrollContainer);
            top = top - scrollElementOffset.y;
            left = left - scrollElementOffset.x;
        }

        const b = new Bounds();
        b.x = left;
        b.y = top;
        b.w = element.width;
        b.h = element.height;
        return b;
    }

    public scrollToY(scrollElement: IContainer, offset: number, _speed: number): void {
        scrollElement.scrollTop = offset;
    }

    public scrollToX(scrollElement: IContainer, offset: number, _speed: number): void {
        scrollElement.scrollLeft = offset;
    }

    public load(data: unknown, success: (score: Score) => void, error: (error: Error) => void): boolean {
        if (data instanceof Score) {
            success(data);
            return true;
        }
        if (data instanceof ArrayBuffer) {
            const byteArray: Uint8Array = new Uint8Array(data as ArrayBuffer);
            success(ScoreLoader.loadScoreFromBytes(byteArray, this._api.settings));
            return true;
        }
        if (data instanceof Uint8Array) {
            success(ScoreLoader.loadScoreFromBytes(data, this._api.settings));
            return true;
        }
        if (typeof data === 'string') {
            TestPlatform.loadFile(data)
                .then(x => {
                    success(ScoreLoader.loadScoreFromBytes(x));
                })
                .catch(error);
            return true;
        }

        return false;
    }

    public loadSoundFont(data: unknown, append: boolean): boolean {
        if (!this._api.player) {
            return false;
        }

        if (data instanceof ArrayBuffer) {
            this._api.player.loadSoundFont(new Uint8Array(data as ArrayBuffer), append);
            return true;
        }
        if (data instanceof Uint8Array) {
            this._api.player.loadSoundFont(data, append);
            return true;
        }
        if (typeof data === 'string') {
            TestPlatform.loadFile(data)
                .then(x => {
                    this._api.player!.loadSoundFont(x, append);
                })
                .catch(e => {
                    this._api.onError(e);
                });
            return true;
        }
        return false;
    }

    public createBackingTrackPlayer(): IAlphaSynth | null {
        const output = this.backingTrackOutput;
        return output ? SynthPlayerFactory.createExternalPlayer(this.synthOutputs, output, this._api.settings) : null;
    }

    public createExternalMediaPlayer(): IAlphaSynth | null {
        const createCustomPlayer = this.createCustomPlayer;
        if (createCustomPlayer) {
            return createCustomPlayer();
        }
        return SynthPlayerFactory.createExternalPlayer(
            this.synthOutputs,
            new ExternalMediaSynthOutput(),
            this._api.settings
        );
    }

    public throttle(action: () => void, delay: number): () => void {
        return TestPlatform.throttle(action, delay);
    }

    public readonly canRenderChanged: IEventEmitter = new EventEmitter();
    public readonly rootContainerBecameVisible: IEventEmitter = new EventEmitter();
}
