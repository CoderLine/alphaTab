import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { EventEmitter, type IEventEmitter } from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Score } from '@coderline/alphatab/model/Score';
import type { InitialSource, IPlatformFacade } from '@coderline/alphatab/platform/IPlatformFacade';
import type { IScoreRenderer } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ExternalMediaSynthOutput } from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { InProcessSynthOutputFactory } from 'test/audio/InProcessSynthOutput';
import { TestHost } from 'test/platform/hosted/HostedFakes';
import { TestPlatform } from 'test/TestPlatform';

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
    /** Reports every placeholder visible, so every partial of a layout is rendered; its images are the results. */
    public readonly host: TestHost = TestPlatformFacade._createHost();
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

    private static _createHost(): TestHost {
        const host = new TestHost('host', [], 0, 0, true);
        host.reportsVisibility = true;
        return host;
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
