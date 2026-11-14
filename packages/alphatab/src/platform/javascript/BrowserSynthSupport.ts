/**@target web */

import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { WebAudioOutput, WebOutputMode } from '@coderline/alphasynth/webaudio/WebAudioOutput';
import type {
    WebWorkerInboundMessage,
    WebWorkerOutboundMessage
} from '@coderline/alphasynth/webaudio/WebTransportProtocol';
import { Logger } from '@coderline/alphatab/Logger';
import { PlayerOutputMode } from '@coderline/alphatab/PlayerSettings';
import type { Settings } from '@coderline/alphatab/Settings';
import type { ISynthPlayerOutput } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import type { IPlayerClock, ISynthPlayerOutputFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';

/**
 * A synthesis worker whose rendered chunks nobody plays. Serves audio exports,
 * which render on the worker but need no audio device.
 * @target web
 * @internal
 */
export class WebSilentSynthOutput implements ISynthPlayerOutput {
    public readonly sampleRate: number;
    public onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;

    private _worker: Worker | null;
    private readonly _channel: MessageChannel = new MessageChannel();

    public constructor(worker: Worker, sampleRate: number) {
        this.sampleRate = sampleRate;
        this._worker = worker;
        worker.addEventListener('message', (e: MessageEvent<WebWorkerOutboundMessage>) => {
            const msg = e.data;
            if (this.onMessage && typeof msg?.cmd === 'string' && !msg.cmd.startsWith('alphasynth.transport.')) {
                this.onMessage(msg as AlphaSynthWorkerMessage);
            }
        });
        const init: WebWorkerInboundMessage = {
            cmd: 'alphasynth.transport.initialize',
            sampleRate,
            port: this._channel.port1,
            chunkFrames: WebAudioOutput.ChunkFrames,
            chunkCount: 2
        };
        worker.postMessage(init, [this._channel.port1]);
    }

    public sendMessage(msg: AlphaSynthWorkerMessage, transfer: ArrayBuffer[]): void {
        this._worker?.postMessage(msg, transfer);
    }

    public activate(): void {}

    public enumerateOutputDevices(): Promise<SynthOutputDevice[]> {
        return Promise.resolve([]);
    }

    public setOutputDevice(_device: SynthOutputDevice | null): Promise<void> {
        return Promise.resolve();
    }

    public getOutputDevice(): Promise<SynthOutputDevice | null> {
        return Promise.resolve(null);
    }

    public destroy(): void {
        this._worker?.terminate();
        this._worker = null;
        this._channel.port2.close();
        this.onMessage = null;
    }
}

/**
 * The browser clock of a player following a media: `performance.timeOrigin + performance.now()`,
 * one time for the page and its workers, and a `setInterval` tick on the page's event loop.
 * @target web
 * @internal
 */
export class WebPlayerClock implements IPlayerClock {
    private _interval: ReturnType<typeof setInterval> | null = null;

    public now(): number {
        return performance.timeOrigin + performance.now();
    }

    public startTicking(intervalMs: number, onTick: () => void): void {
        this.stopTicking();
        this._interval = setInterval(onTick, intervalMs);
    }

    public stopTicking(): void {
        if (this._interval !== null) {
            clearInterval(this._interval);
            this._interval = null;
        }
    }
}

/**
 * The browser outputs of the alphasynth player: a `WebAudioOutput` on alphaTab's
 * synthesis worker and audio worklet, or a worker without audio output.
 * @target web
 * @internal
 */
export class WebSynthOutputFactory implements ISynthPlayerOutputFactory {
    /**
     * The name under which `Environment.initializeAudioWorklet` registers the
     * alphasynth audio consumer in alphaTab's audio worklet.
     */
    public static readonly ProcessorName: string = 'alphasynth';

    private readonly _settings: Settings;
    private readonly _createWorker: (settings: Settings) => Worker;
    private readonly _addWorkletModule: (context: AudioContext, settings: Settings) => Promise<void>;

    /**
     * @param createWorker Starts a worker running alphaTab's worker entry, which hosts the synthesizer.
     * @param addWorkletModule Loads alphaTab's audio worklet entry into the context.
     */
    public constructor(
        settings: Settings,
        createWorker: (settings: Settings) => Worker,
        addWorkletModule: (context: AudioContext, settings: Settings) => Promise<void>
    ) {
        this._settings = settings;
        this._createWorker = createWorker;
        this._addWorkletModule = addWorkletModule;
    }

    public createAudioOutput(settings: Settings): ISynthPlayerOutput {
        const output = new WebAudioOutput({
            createWorker: () => this._createWorker(settings),
            addWorkletModule: (context: AudioContext) => this._addWorkletModule(context, settings),
            processorName: WebSynthOutputFactory.ProcessorName,
            bufferTimeMs: settings.player.bufferTimeInMilliseconds,
            outputMode:
                settings.player.outputMode === PlayerOutputMode.WebAudioAudioWorklets
                    ? WebOutputMode.Auto
                    : WebOutputMode.ScriptProcessor
        });
        output.init().catch((e: Error) => {
            Logger.error('Player', 'Failed to initialize the audio output', e);
        });
        return output;
    }

    public createSilentOutput(sampleRate: number): ISynthPlayerOutput {
        return new WebSilentSynthOutput(this._createWorker(this._settings), sampleRate);
    }

    public createClock(): IPlayerClock {
        return new WebPlayerClock();
    }
}
