import { Environment } from '@coderline/alphatab/Environment';
import { SettingsSerializer } from '@coderline/alphatab/generated/SettingsSerializer';
import { MapObjectReader } from '@coderline/alphatab/io/MapObjectReader';
import { Logger } from '@coderline/alphatab/Logger';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import type { Score } from '@coderline/alphatab/model/Score';
import { FontCalibration } from '@coderline/alphatab/platform/javascript/FontCalibration';
import type { WorkerFontData } from '@coderline/alphatab/platform/javascript/WebFontCollector';
import { type FontSizeDefinition, FontSizes } from '@coderline/alphatab/platform/svg/FontSizes';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';
import type {
    IAlphaTabWorkerGlobalScope,
    IAlphaTabWorkerMessage
} from '@coderline/alphatab/platform/worker/AlphaTabWorkerProtocol';
import { WorkerScoreEncoding } from '@coderline/alphatab/platform/worker/WorkerScoreEncoding';
import type { RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { BoundsLookupWireWriter } from '@coderline/alphatab/rendering/utils/BoundsLookupWireWriter';
import { Settings } from '@coderline/alphatab/Settings';

/**
 * @internal
 * @partial
 */
export class AlphaTabWebWorker {
    private _renderer!: ScoreRenderer;
    /**
     * @target web
     */
    private _boundsWire: BoundsLookupWireWriter | null = null;
    private _scoreId = 0;
    private _main: IAlphaTabWorkerGlobalScope<IAlphaTabWorkerMessage>;
    /**
     * Pending font registrations and the messages which arrived after them, in arrival order.
     * @target web
     */
    private _fontRegistration: Promise<void> | null = null;
    /**
     * @target web
     */
    private _canRegisterFonts: boolean | null = null;

    public constructor(main: IAlphaTabWorkerGlobalScope<IAlphaTabWorkerMessage>) {
        this._main = main;
        main.addEventListener('message', e => this._handleMessage(e));
    }

    public static init(): void {
        new AlphaTabWebWorker(Environment.getGlobalWorkerScope<IAlphaTabWorkerMessage>());
    }

    private _handleMessage(e: MessageEvent<IAlphaTabWorkerMessage>): void {
        const data = e.data;
        if (!data?.cmd) {
            return;
        }
        /*@target web*/
        if (this._queueBehindFonts(data)) {
            return;
        }
        this._handleCommand(data);
    }

    private _handleCommand(data: IAlphaTabWorkerMessage): void {
        switch (data.cmd) {
            case 'alphaTab.initialize':
                const settings = new Settings();
                SettingsSerializer.read(settings, new MapObjectReader(data.settings));
                Logger.logLevel = settings.core.logLevel;
                this._renderer = new ScoreRenderer(settings);
                /*@target web*/
                this._installBoundsWire();
                this._renderer.partialRenderFinished.on(result => {
                    this._main.postMessage({
                        cmd: 'alphaTab.partialRenderFinished',
                        result: result
                    });
                });
                this._renderer.partialLayoutFinished.on(result => {
                    this._main.postMessage({
                        cmd: 'alphaTab.partialLayoutFinished',
                        result: result
                    });
                });
                this._renderer.renderFinished.on(result => {
                    this._main.postMessage({
                        cmd: 'alphaTab.renderFinished',
                        result: result
                    });
                });
                this._renderer.postRenderFinished.on(() => this._postRenderFinished());
                this._renderer.preRender.on(resize => {
                    this._main.postMessage({
                        cmd: 'alphaTab.preRender',
                        resize: resize
                    });
                });
                this._renderer.error.on(this._error.bind(this));
                break;
            case 'alphaTab.render':
                this._renderer.render(data.renderHints);
                break;
            case 'alphaTab.resizeRender':
                try {
                    this._renderer.resizeRender();
                } finally {
                    this._main.postMessage({ cmd: 'alphaTab.resizeRenderFinished' });
                }
                break;
            case 'alphaTab.renderResult':
                this._renderer.renderResult(data.resultId);
                break;
            case 'alphaTab.setWidth':
                this._renderer.width = data.width;
                break;
            case 'alphaTab.renderScore':
                this._scoreId = data.scoreId;
                this._updateFontSizes(data.fontSizes);
                this._renderScore(data.score, data.trackIndexes, data.renderHints);
                break;
            case 'alphaTab.updateSettings':
                this._updateSettings(data.settings);
                break;
        }
    }

    /**
     * Registers the fonts sent along with a score before the score is rendered. Messages arriving meanwhile
     * wait behind the registration.
     * @returns `true` if the message runs later.
     * @target web
     */
    private _queueBehindFonts(data: IAlphaTabWorkerMessage): boolean {
        const fonts = data.cmd === 'alphaTab.renderScore' ? data.fonts : null;
        let queued: Promise<void>;
        const pending = this._fontRegistration;
        if (pending) {
            queued = pending.then(() => {
                const registration = fonts ? this._registerFonts(fonts) : null;
                if (registration) {
                    return registration.then(() => this._runQueuedCommand(data));
                }
                this._runQueuedCommand(data);
                return undefined;
            });
        } else {
            const registration = fonts ? this._registerFonts(fonts) : null;
            if (!registration) {
                return false;
            }
            queued = registration.then(() => this._runQueuedCommand(data));
        }
        const tracked: Promise<void> = queued.then(() => {
            if (this._fontRegistration === tracked) {
                this._fontRegistration = null;
            }
        });
        this._fontRegistration = tracked;
        return true;
    }

    /**
     * @target web
     */
    private _runQueuedCommand(data: IAlphaTabWorkerMessage): void {
        try {
            this._handleCommand(data);
        } catch (e) {
            this._error(e as Error);
        }
    }

    /**
     * Adds the sent faces to the worker's fonts and records the calibration widths for the canvas text measurer.
     * Without `FontFace` support or a 2D `OffscreenCanvas` the data is ignored, the canvas cannot measure then.
     * @returns The pending registration, or `null` if nothing is pending.
     * @target web
     */
    private _registerFonts(fonts: unknown): Promise<void> | null {
        const fontSet = (Environment.globalThis as { fonts?: FontFaceSet }).fonts;
        if (this._canRegisterFonts === null) {
            this._canRegisterFonts =
                !!fontSet &&
                typeof FontFace !== 'undefined' &&
                typeof OffscreenCanvas !== 'undefined' &&
                FontCalibration.createContext() !== null;
        }
        if (!this._canRegisterFonts) {
            return null;
        }

        const data = fonts as WorkerFontData;
        const loads: Promise<FontFace>[] = [];
        for (const face of data.faces) {
            try {
                const fontFace = new FontFace(face.family, face.source, face.descriptors as FontFaceDescriptors);
                fontSet!.add(fontFace);
                loads.push(fontFace.load());
            } catch (e) {
                Logger.debug('Font', `Could not register a font face of '${face.family}'`, e);
            }
        }

        const apply = () => {
            for (const c of data.calibrations) {
                FontCalibration.expectedWidths.set(c.key, c.width);
            }
            TextFontsVersion.increment();
        };
        if (loads.length === 0) {
            apply();
            return null;
        }
        return Promise.allSettled(loads).then(apply);
    }

    private _deserializeScore(data: unknown): Score {
        /*@target web*/
        if (data instanceof Uint8Array) {
            return WorkerScoreEncoding.decode(data, this._renderer.settings);
        }
        return JsonConverter.jsObjectToScore(data, this._renderer.settings);
    }

    private _postRenderFinished(): void {
        /*@target web*/
        if (this._postBoundsLookupWire()) {
            return;
        }
        this._main.postMessage({
            cmd: 'alphaTab.postRenderFinished',
            scoreId: this._scoreId,
            boundsLookup: this._renderer.boundsLookup?.toJson() ?? null
        });
    }

    /**
     * The main thread is the only consumer of the bounds, so the renderer writes them in wire format
     * and its `boundsLookup` stays null.
     * @target web
     */
    private _installBoundsWire(): void {
        this._boundsWire = new BoundsLookupWireWriter();
        this._renderer.boundsWriter = this._boundsWire;
    }

    /**
     * @target web
     */
    private _postBoundsLookupWire(): boolean {
        const data = this._boundsWire?.encode() ?? null;
        if (!data) {
            return false;
        }
        (this._main as unknown as DedicatedWorkerGlobalScope).postMessage(
            { cmd: 'alphaTab.postRenderFinishedWire', scoreId: this._scoreId, boundsLookup: data },
            [data.buffer]
        );
        return true;
    }

    private _updateFontSizes(fontSizes: Map<string, FontSizeDefinition>): void {
        for (const [k, v] of fontSizes) {
            FontSizes.addLookup(k, v);
        }
    }

    private _updateSettings(json: unknown): void {
        SettingsSerializer.read(this._renderer.settings, new MapObjectReader(json));
    }

    private _renderScore(data: unknown, trackIndexes: number[] | null, renderHints?: RenderHints): void {
        try {
            const score = data == null ? null : this._deserializeScore(data);
            this._renderer.renderScore(score, trackIndexes, renderHints);
        } catch (e) {
            this._error(e as Error);
        }
    }

    private _error(error: Error): void {
        Logger.error('Worker', 'An unexpected error occurred in worker', error);
        this._main.postMessage({
            cmd: 'alphaTab.error',
            error: error
        });
    }
}
