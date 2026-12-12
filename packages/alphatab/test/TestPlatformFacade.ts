import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { EventEmitter, type IEventEmitter } from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Score } from '@coderline/alphatab/model/Score';
import type { AlphaTabSurface } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import type { IHostRoot } from '@coderline/alphatab/platform/hosted/IHostRoot';
import type { IRenderImageAdapter } from '@coderline/alphatab/platform/hosted/IRenderImageAdapter';
import type { IScrollPort } from '@coderline/alphatab/platform/hosted/IScrollPort';
import { RenderSurfaceChange } from '@coderline/alphatab/platform/hosted/RenderSurfaceModel';
import type { InitialSource, IPlatformFacade } from '@coderline/alphatab/platform/IPlatformFacade';
import type { IScoreRenderer } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ExternalMediaSynthOutput } from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { InProcessSynthOutputFactory } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';

/**
 * A host of fixed size without UI: its root is its viewport, it scrolls instantly and reports every placeholder
 * visible, so every partial of a layout is rendered. The images it keeps are the render results.
 * @internal
 */
export class TestHost implements IHostRoot, IScrollPort, IRenderImageAdapter {
    private _width: number = 0;
    private _height: number = 0;
    private _surface: AlphaTabSurface | null = null;
    private _unsubscribe: (() => void) | null = null;

    public isVisible: boolean = true;
    public scrollX: number = 0;
    public scrollY: number = 0;
    public contentLeft: number = 0;
    public contentTop: number = 0;
    public readonly retentionBudget: number = 0;
    /** The raster density the host attaches with. */
    public renderScale: number = 1;
    /** The number of images created from render results. */
    public imagesCreated: number = 0;
    /** Whether the host draws the render results; otherwise `create` returns `null` for them. */
    public canDraw: boolean = true;
    /** The number of times another host took the surface or the API object was destroyed. */
    public detachedCalls: number = 0;

    public get width(): number {
        return this._width;
    }

    /**
     * Resizes the root and the viewport.
     */
    public set width(value: number) {
        if (value !== this._width) {
            this._width = value;
            this._surface?.viewportChanged();
        }
    }

    public get height(): number {
        return this._height;
    }

    public set height(value: number) {
        if (value !== this._height) {
            this._height = value;
            this._surface?.viewportChanged();
        }
    }

    public get viewportWidth(): number {
        return this._width;
    }

    public get viewportHeight(): number {
        return this._height;
    }

    public get surface(): AlphaTabSurface {
        return this._surface!;
    }

    public attach(surface: AlphaTabSurface): void {
        this._surface = surface;
        surface.useViewportVisibility = false;
        const model = surface.renderSurface;
        this._unsubscribe = model.addChangeListener((change, index) => {
            if (change === RenderSurfaceChange.Added) {
                model.setVisible(model.resultIdAt(index), true);
            }
        });
        surface.attach(this, this, this, this.renderScale, 1, this._onDetached);
    }

    /**
     * Attaches again with another raster density, like a host moved to a display of other scaling.
     */
    public changeRenderScale(scale: number): void {
        this.renderScale = scale;
        this.surface.attach(this, this, this, scale, 1, this._onDetached);
    }

    public detach(): void {
        const surface = this._surface;
        if (surface !== null) {
            surface.detach(this);
            this._detached();
        }
    }

    /**
     * Changes the visibility of the root.
     */
    public changeVisibility(visible: boolean): void {
        this.isVisible = visible;
        this._surface?.rootChanged();
    }

    public pointerDown(x: number, y: number): boolean {
        return this.surface.pointerDown(x, y);
    }

    public pointerMove(x: number, y: number): void {
        this.surface.pointerMove(x, y);
    }

    public pointerUp(x: number, y: number): boolean {
        return this.surface.pointerUp(x, y);
    }

    public scrollToX(offset: number, _durationMs: number): void {
        this.scrollX = offset;
    }

    public scrollToY(offset: number, _durationMs: number): void {
        this.scrollY = offset;
    }

    public stopScrolling(): void {}

    public create(result: RenderFinishedEventArgs): unknown | null {
        if (!this.canDraw) {
            return null;
        }
        this.imagesCreated++;
        return result;
    }

    public release(_image: unknown): void {}

    private readonly _onDetached: () => void;

    public constructor() {
        this._onDetached = () => {
            this.detachedCalls++;
            this._detached();
        };
    }

    private _detached(): void {
        const unsubscribe = this._unsubscribe;
        this._unsubscribe = null;
        if (unsubscribe !== null) {
            unsubscribe();
        }
    }
}

/**
 * The deferred UI work of a test platform which runs only when the test runs it.
 * @internal
 */
export class ManualDispatcher {
    private _actions: (() => void)[] = [];

    public get pending(): number {
        return this._actions.length;
    }

    public post(action: () => void): void {
        this._actions.push(action);
    }

    /**
     * Runs the queued actions, also those queued meanwhile, in order.
     */
    public runAll(): void {
        while (this._actions.length > 0) {
            const actions = this._actions;
            this._actions = [];
            for (const a of actions) {
                a();
            }
        }
    }
}

/**
 * The platform services of the tests: no DOM, players and audio exporters synthesize in process
 * ({@link InProcessSynthOutputFactory}), and its {@link host} attaches when the API object is constructed.
 * @internal
 */
export class TestPlatformFacade implements IPlatformFacade<unknown> {
    public readonly host: TestHost = new TestHost();
    /** Creates the synthesis workers of the players and exporters of this platform. */
    public readonly synthOutputs: InProcessSynthOutputFactory = new InProcessSynthOutputFactory();
    /** The media the backing-track player follows; without it the platform creates no backing-track player. */
    public backingTrackOutput: IBackingTrackSynthOutput | null = null;
    /** Creates the synthesizer and external-media players instead of the platform when set. */
    public createCustomPlayer: (() => IAlphaSynth) | null = null;
    /** The number of audio exporters created by {@link createWorkerAudioExporter}. */
    public workerAudioExporters: number = 0;
    public areWorkersSupported: boolean = false;
    public canRender: boolean = true;
    public readonly resizeThrottle: number = 10;
    public readonly canRenderChanged: IEventEmitter = new EventEmitter();
    public isUiThread: boolean = true;
    /** The actions posted to the UI thread while {@link isUiThread} is false. */
    public readonly uiThread: ManualDispatcher = new ManualDispatcher();
    /** Runs the deferred UI work when set; otherwise it runs on `setImmediate`. */
    public dispatcher: ManualDispatcher | null = null;
    /** The number of times the API object asked for its initial source. */
    public initialSourceCalls: number = 0;
    public initial: InitialSource | null = null;

    private _api: AlphaTabApiBase<unknown> | null = null;

    public get api(): AlphaTabApiBase<unknown> {
        return this._api!;
    }

    public initialize(api: AlphaTabApiBase<unknown>): void {
        this._api = api;
        this.host.attach(api.surface);
    }

    public destroy(): void {}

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
        return SynthPlayerFactory.createPlayer(this.synthOutputs, this.api.settings);
    }

    public createBackingTrackPlayer(): IAlphaSynth | null {
        const output = this.backingTrackOutput;
        return output ? SynthPlayerFactory.createExternalPlayer(this.synthOutputs, output, this.api.settings) : null;
    }

    public createExternalMediaPlayer(): IAlphaSynth | null {
        const createCustomPlayer = this.createCustomPlayer;
        if (createCustomPlayer) {
            return createCustomPlayer();
        }
        return SynthPlayerFactory.createExternalPlayer(
            this.synthOutputs,
            new ExternalMediaSynthOutput(),
            this.api.settings
        );
    }

    public load(data: unknown, success: (score: Score) => void, error: (error: Error) => void): boolean {
        if (data instanceof Score) {
            success(data);
            return true;
        }
        if (data instanceof ArrayBuffer) {
            const byteArray: Uint8Array = new Uint8Array(data as ArrayBuffer);
            success(ScoreLoader.loadScoreFromBytes(byteArray, this.api.settings));
            return true;
        }
        if (data instanceof Uint8Array) {
            success(ScoreLoader.loadScoreFromBytes(data, this.api.settings));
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
        const player = this.api.player;
        if (!player) {
            return false;
        }

        if (data instanceof ArrayBuffer) {
            player.loadSoundFont(new Uint8Array(data as ArrayBuffer), append);
            return true;
        }
        if (data instanceof Uint8Array) {
            player.loadSoundFont(data, append);
            return true;
        }
        if (typeof data === 'string') {
            TestPlatform.loadFile(data)
                .then(x => {
                    player.loadSoundFont(x, append);
                })
                .catch(e => {
                    this.api.onError(e);
                });
            return true;
        }
        return false;
    }

    public postToUi(action: () => void): void {
        this.uiThread.post(action);
    }

    public beginInvoke(action: () => void): void {
        const dispatcher = this.dispatcher;
        if (dispatcher) {
            dispatcher.post(action);
        } else {
            setImmediate(action);
        }
    }

    public throttle(action: () => void, delay: number): () => void {
        return TestPlatform.throttle(action, delay);
    }

    public now(): number {
        return Date.now();
    }

    public discardRenderResult(_result: RenderFinishedEventArgs): void {}

    public initialSource(): InitialSource | null {
        this.initialSourceCalls++;
        return this.initial;
    }

    public triggerEvent(_name: string, _details: unknown, _nativeEvent?: unknown): void {}
}
