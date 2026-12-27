import type { ISynthRendererOutput } from '@coderline/alphasynth/player/ISynthRendererOutput';
import { Logger } from '@coderline/alphasynth/player/Logger';
import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TransportAction } from '@coderline/alphasynth/player/TransportAction';
import { PortAudioConsumer, type PortAudioConsumerStats } from '@coderline/alphasynth/webaudio/PortAudioConsumer';
import type {
    WebTransportEndMessage,
    WebTransportPortMessage,
    WebTransportSetupMessage,
    WebTransportStatsReply,
    WebWorkerInboundMessage,
    WebWorkerOutboundMessage
} from '@coderline/alphasynth/webaudio/WebTransportProtocol';

/**
 * Which node plays the audio on the web.
 *
 * @internal
 */
export enum WebOutputMode {
    /** AudioWorklet when available in a secure context and its module loads, else ScriptProcessor. */
    Auto = 0,
    /** AudioWorklet consumer on the audio thread. */
    AudioWorklet = 1,
    /** ScriptProcessor consumer on the main thread (non-secure contexts, old browsers). */
    ScriptProcessor = 2
}

/**
 * Host-supplied pieces of the web output. Only `createWorker` is required;
 * nothing is loaded from a hard-coded URL.
 *
 * @internal
 */
export interface WebAudioOutputOptions {
    /** Creates the worker that runs `SynthWorkerHost.install` (e.g. the `alphaSynth.worker` entry). */
    createWorker: () => Worker;
    /**
     * Loads the module that calls `SynthProcessor.register(processorName)` into
     * `context.audioWorklet`. Required for {@link WebOutputMode.AudioWorklet}; without
     * it, {@link WebOutputMode.Auto} falls back to ScriptProcessor.
     */
    addWorkletModule?: ((context: AudioContext) => Promise<void>) | null;
    /** Registered processor name (default `alphasynth-processor`). */
    processorName?: string;
    /**
     * Context to play into. When omitted a new `AudioContext` is created at the
     * device sample rate, owned (suspended while idle, closed on destroy) by the output.
     */
    context?: AudioContext | null;
    /** Buffer time in ms; the transport keeps half of it rendered ahead (default 500 → 250 ms). */
    bufferTimeMs?: number;
    /** Output node selection (default {@link WebOutputMode.Auto}). */
    outputMode?: WebOutputMode;
}

/**
 * Transport counters of all three threads, for diagnostics and benchmarks.
 *
 * @internal
 */
export interface WebTransportStats {
    /** Messages the main thread posted to / received from the worker. */
    mainPosted: number;
    mainReceived: number;
    /** Worker counters (sink port + main scope); null when the worker did not answer. */
    worker: WebTransportStatsReply | null;
    /** Consumer counters; null when the consumer did not answer or the context never ran. */
    consumer: PortAudioConsumerStats | null;
}

/** `AudioContext` with the optional output-device API (Chromium 110+). */
interface SinkSelectableContext extends AudioContext {
    readonly sinkId?: string | object;
    setSinkId?(sinkId: string): Promise<void>;
}

/**
 * Web Audio {@link ISynthOutput}: a worker renders, an AudioWorklet (or a
 * ScriptProcessor fallback) plays, connected by a direct `MessageChannel`
 * carrying pooled transferable chunks — no SharedArrayBuffer, so no
 * cross-origin isolation is needed, and main-thread jank cannot starve the
 * audio in AudioWorklet mode (the main thread only relays control messages).
 *
 * The engine renders at the context's sample rate. An owned context is
 * suspended shortly after playback stops or pauses (once the pause fade has
 * played) and no one-shot sounds any more, and resumed on play (also a transport
 * play), on a one-shot request or on {@link activate}. Resuming covers every state
 * except `running` and `closed`, including WebKit's `interrupted`. A context handed out through
 * {@link shareContext} is not suspended any more.
 *
 * The node exists from the first moment the context runs. Browsers keep an AudioWorkletNode and its
 * context in memory until its processor has ended, which it can only do while the context runs, so a
 * context that never ran must not have one.
 *
 * The node plays into {@link destination}, by default the context's own destination. Every start
 * of a song or one-shot reads the target again, so a page that redefined `context.destination`
 * is followed.
 *
 * The worker counts frames when they are handed to the context; the delay
 * from there to the listener, the context's `outputLatency + baseLatency`
 * (plus one buffer of a ScriptProcessor), is
 * sent to the worker as `alphasynth.setOutputLatency` when the context runs
 * and whenever the value changes, so a handler following a media line renders
 * for the moment its audio is heard. The same message goes to {@link onMessage},
 * so a host following the frames played reports what is heard.
 *
 * A player can be connected before {@link init} finishes: control messages
 * sent earlier are kept and delivered in order once the worker exists, so
 * `player.connect(output); output.init()` needs no await in between.
 *
 * @internal
 */
export class WebAudioOutput implements ISynthRendererOutput {
    /** Frames per transport chunk (8 render quanta). */
    static readonly ChunkFrames: number = 1024;
    private static readonly _scriptProcessorFrames: number = 4096;
    /** Delay before suspending an idle owned context; covers the 80 ms pause fade plus transport hops. */
    private static readonly _suspendDelayMs: number = 250;

    private readonly _options: WebAudioOutputOptions;
    private _context: AudioContext | null = null;
    private _ownsContext: boolean = false;
    private _mode: WebOutputMode = WebOutputMode.Auto;
    private _worker: Worker | null = null;
    private _node: AudioNode | null = null;
    private _destination: AudioNode | null = null;
    /** What {@link _node} is connected to. */
    private _target: AudioNode | null = null;
    private _contextShared: boolean = false;
    /** The consumer's end of the chunk channel, until {@link _createNode} passes it on. */
    private _chunkPort: MessagePort | null = null;
    private _consumerPort: MessagePort | null = null;
    private _mainConsumer: PortAudioConsumer | null = null;
    private _suspendTimer: ReturnType<typeof setTimeout> | null = null;
    private _statsWaiters: Array<(reply: WebTransportStatsReply | null) => void> = [];
    private _consumerStatsWaiters: Array<(stats: PortAudioConsumerStats | null) => void> = [];
    private _posted: number = 0;
    private _received: number = 0;
    /** An object of its own, for handlers which must not hold this output. */
    private readonly _lifetime = { destroyed: false };
    /** Control messages sent before {@link init} created the worker. */
    private _queued: Array<{ msg: AlphaSynthWorkerMessage; transfer: ArrayBuffer[] }> = [];
    private _mainPlaying: boolean = false;
    /** `performance.now()` time the last reported one-shot ends. */
    private _oneShotEnd: number = 0;
    /** The device chosen before {@link init} created the context; applied by `init`. */
    private _pendingDevice: SynthOutputDevice | null = null;
    private _hasPendingDevice: boolean = false;
    /** The output latency the worker uses in milliseconds; it starts at 0. */
    private _sentLatencyMs: number = 0;
    /** The last non-zero `outputLatency` of the context in seconds; 0 before the first. */
    private _knownOutputLatency: number = 0;
    private readonly _onContextStateChange = () => {
        this._createNode();
        this._updateLatency();
    };

    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;

    constructor(options: WebAudioOutputOptions) {
        this._options = options;
    }

    get sampleRate(): number {
        return this._context?.sampleRate ?? 44100;
    }

    /** The context audio is played into (null before {@link init}). */
    get context(): AudioContext | null {
        return this._context;
    }

    /**
     * The context for code that may play its own sound in it: from the first call on it is no
     * longer suspended while the output is idle.
     */
    shareContext(): AudioContext | null {
        if (this._context !== null) {
            this._contextShared = true;
            this._clearSuspend();
        }
        return this._context;
    }

    /** The node the audio is played into; null for the destination of the context. */
    get destination(): AudioNode | null {
        return this._destination;
    }

    set destination(value: AudioNode | null) {
        // the node which would refuse the connection might not exist yet
        if (value !== null && this._context !== null && value.context !== this._context) {
            throw new DOMException('The destination belongs to another AudioContext', 'InvalidAccessError');
        }
        this._connect(value);
        this._destination = value;
    }

    /** The consumer actually in use after {@link init}. */
    get mode(): WebOutputMode {
        return this._mode;
    }

    /** Creates (or adopts) the context, the consumer node and the worker, and connects them. */
    async init(): Promise<void> {
        const options = this._options;
        const context = options.context ?? new AudioContext();
        this._ownsContext = options.context === undefined || options.context === null;
        this._context = context;
        const sampleRate = context.sampleRate;
        if (this._hasPendingDevice) {
            this._hasPendingDevice = false;
            const device = this._pendingDevice;
            this._pendingDevice = null;
            try {
                await this.setOutputDevice(device);
            } catch (e) {
                // an unavailable device leaves the context on the default device
                Logger.warning('WebAudioOutput', `output device not applied: ${(e as Error).message}`);
            }
        }

        const requested = options.outputMode ?? WebOutputMode.Auto;
        const addModule = options.addWorkletModule ?? null;
        const workletAvailable =
            addModule !== null &&
            typeof AudioWorkletNode !== 'undefined' &&
            context.audioWorklet !== undefined &&
            (typeof isSecureContext === 'undefined' || isSecureContext);
        if (requested === WebOutputMode.AudioWorklet && !workletAvailable) {
            throw new Error(
                'AudioWorklet output requested but unavailable (needs addWorkletModule and a secure context)'
            );
        }
        this._mode =
            requested === WebOutputMode.ScriptProcessor || !workletAvailable
                ? WebOutputMode.ScriptProcessor
                : WebOutputMode.AudioWorklet;
        if (this._mode === WebOutputMode.AudioWorklet) {
            try {
                await (addModule as (context: AudioContext) => Promise<void>)(context);
            } catch (e) {
                // closing the context aborts the load
                if (this._lifetime.destroyed) {
                    return;
                }
                if (requested === WebOutputMode.AudioWorklet) {
                    throw e;
                }
                Logger.warning(
                    'WebAudioOutput',
                    `audio worklet not loaded, the audio plays through a ScriptProcessor on the main thread: ${(e as Error).message}`
                );
                this._mode = WebOutputMode.ScriptProcessor;
            }
        }
        if (this._lifetime.destroyed) {
            return;
        }

        const chunkFrames = WebAudioOutput.ChunkFrames;
        const targetFrames = (((options.bufferTimeMs ?? 500) / 2) * sampleRate) / 1000;
        let chunkCount = Math.max(2, Math.ceil(targetFrames / chunkFrames));
        if (this._mode === WebOutputMode.ScriptProcessor) {
            chunkCount = Math.max(chunkCount, Math.ceil((2 * WebAudioOutput._scriptProcessorFrames) / chunkFrames) + 1);
        }

        const channel = new MessageChannel();
        this._chunkPort = channel.port2;
        context.addEventListener('statechange', this._onContextStateChange);

        const worker = options.createWorker();
        worker.onmessage = (e: MessageEvent<WebWorkerOutboundMessage>) => this._onWorkerMessage(e.data);
        this._worker = worker;
        this._post(
            {
                cmd: 'alphasynth.transport.initialize',
                sampleRate: sampleRate,
                port: channel.port1,
                chunkFrames: chunkFrames,
                chunkCount: chunkCount
            },
            [channel.port1]
        );
        const queued = this._queued;
        this._queued = [];
        for (const q of queued) {
            this.sendMessage(q.msg, q.transfer);
        }
        this._onContextStateChange();
    }

    /** Creates the node that plays the audio and connects it, once the context runs. */
    private _createNode(): void {
        const context = this._context;
        const port = this._chunkPort;
        if (context === null || port === null || context.state !== 'running') {
            return;
        }
        this._chunkPort = null;
        if (this._mode === WebOutputMode.AudioWorklet) {
            const node = new AudioWorkletNode(context, this._options.processorName ?? 'alphasynth-processor', {
                numberOfInputs: 0,
                numberOfOutputs: 1,
                outputChannelCount: [2]
            });
            node.port.onmessage = (e: MessageEvent<WebTransportStatsReply>) => this._onConsumerControl(e.data);
            const connect: WebTransportSetupMessage = { cmd: 'alphasynth.transport.connect', port: port };
            node.port.postMessage(connect, [port]);
            this._consumerPort = node.port;
            this._node = node;
        } else {
            const consumer = new PortAudioConsumer(
                (m: WebTransportPortMessage, transfer: Transferable[]) => port.postMessage(m, transfer),
                () => context.currentTime
            );
            port.onmessage = (ev: MessageEvent<WebTransportPortMessage>) => consumer.receive(ev.data);
            const node = context.createScriptProcessor(WebAudioOutput._scriptProcessorFrames, 0, 2);
            node.onaudioprocess = (ev: AudioProcessingEvent) => {
                const b = ev.outputBuffer;
                consumer.render(b.getChannelData(0), b.getChannelData(1), b.length);
            };
            this._consumerPort = port;
            this._mainConsumer = consumer;
            this._node = node;
        }
        this._connect(this._destination);
    }

    sendMessage(msg: AlphaSynthWorkerMessage, transfer: ArrayBuffer[]): void {
        if (this._worker === null) {
            if (!this._lifetime.destroyed) {
                this._queued.push({ msg: msg, transfer: transfer });
            }
            return;
        }
        if (WebAudioOutput._startsPlayback(msg)) {
            this._connect(this._destination);
            this._resume();
        }
        this._post(msg, transfer);
        this._updateLatency();
    }

    activate(): void {
        this._resume();
    }

    /**
     * Whether `msg` starts audio: play, a one-shot, or the transport play of a timeline host,
     * which also starts the sound of a sound font joining a silent playback.
     */
    private static _startsPlayback(msg: AlphaSynthWorkerMessage): boolean {
        if (msg.cmd === 'alphasynth.play' || msg.cmd === 'alphasynth.playOneShot') {
            return true;
        }
        return (
            msg.cmd === 'alphasynth.transport' &&
            (msg.action === TransportAction.Play || msg.action === TransportAction.PlayWithCountIn)
        );
    }

    /** Whether the browser can route a context to a chosen device (`AudioContext.setSinkId`). */
    get canSelectOutputDevice(): boolean {
        const ctx = this._context as SinkSelectableContext | null;
        if (ctx !== null) {
            return typeof ctx.setSinkId === 'function';
        }
        return (
            typeof AudioContext !== 'undefined' &&
            typeof (AudioContext.prototype as SinkSelectableContext).setSinkId === 'function'
        );
    }

    /**
     * The selected output device, or null for the system default or where the
     * browser cannot select devices (alphaTab semantics).
     */
    async getOutputDevice(): Promise<SynthOutputDevice | null> {
        const ctx = this._context as SinkSelectableContext | null;
        if (ctx === null || typeof ctx.sinkId !== 'string' || ctx.sinkId === '' || ctx.sinkId === 'default') {
            return null;
        }
        const sinkId = ctx.sinkId;
        const known = (await this.enumerateOutputDevices()).find((d: SynthOutputDevice) => d.deviceId === sinkId);
        return known ?? { deviceId: sinkId, label: sinkId, isDefault: false };
    }

    /**
     * Routes the context to `device` (`null` = system default); no-op where the browser cannot
     * select devices. Before {@link init} the device is kept and applied to the new context.
     */
    async setOutputDevice(device: SynthOutputDevice | null): Promise<void> {
        const ctx = this._context as SinkSelectableContext | null;
        if (ctx === null) {
            this._pendingDevice = device;
            this._hasPendingDevice = true;
            return;
        }
        if (typeof ctx.setSinkId !== 'function') {
            return;
        }
        await ctx.setSinkId(device !== null ? device.deviceId : '');
    }

    /**
     * Audio output devices, one per physical device, with the system default
     * flagged ({@link toOutputDevices}); empty where the browser cannot select
     * devices. Requests the media permission first, because most browsers
     * only report device labels after it; a denied permission still lists the
     * devices the browser exposes.
     */
    async enumerateOutputDevices(): Promise<SynthOutputDevice[]> {
        if (!this.canSelectOutputDevice || typeof navigator === 'undefined' || navigator.mediaDevices === undefined) {
            return [];
        }
        const media = navigator.mediaDevices;
        if (typeof media.getUserMedia === 'function') {
            try {
                const stream = await media.getUserMedia({ audio: true });
                for (const track of stream.getTracks()) {
                    track.stop();
                }
            } catch (e) {
                Logger.warning('WebAudioOutput', `output device permission rejected: ${(e as Error).message}`);
            }
        }
        return WebAudioOutput.toOutputDevices(await media.enumerateDevices());
    }

    /**
     * Maps `enumerateDevices()` results to output devices like alphaTab's
     * `WebAudioHelper.enumerateOutputDevices`: audio outputs only, one per
     * `groupId` (Chromium lists the default device a second time with id
     * `'default'`), the device with id `'default'`/`''` or sharing its group
     * flagged as default, else the first.
     */
    static toOutputDevices(devices: MediaDeviceInfo[]): SynthOutputDevice[] {
        const byGroup = new Map<string, SynthOutputDevice>();
        let defaultGroup: string | null = null;
        for (const d of devices) {
            if (d.kind !== 'audiooutput') {
                continue;
            }
            byGroup.set(d.groupId, { deviceId: d.deviceId, label: d.label, isDefault: false });
            if (d.deviceId === 'default' || d.deviceId === '') {
                defaultGroup = d.groupId;
            }
        }
        const result = Array.from(byGroup.values());
        let flagged: SynthOutputDevice | undefined = result.find(
            (d: SynthOutputDevice) => d.deviceId === 'default' || d.deviceId === ''
        );
        if (flagged === undefined && defaultGroup !== null) {
            flagged = byGroup.get(defaultGroup);
        }
        if (flagged === undefined && result.length > 0) {
            flagged = result[0];
        }
        if (flagged !== undefined) {
            flagged.isDefault = true;
        }
        return result;
    }

    /** Collects the transport counters of the main thread, the worker and the consumer. */
    async getTransportStats(): Promise<WebTransportStats> {
        const worker = new Promise<WebTransportStatsReply | null>(resolve => {
            this._statsWaiters.push(resolve);
            this._post({ cmd: 'alphasynth.transport.stats' }, []);
        });
        let consumer: Promise<PortAudioConsumerStats | null>;
        const port = this._consumerPort;
        if (this._mainConsumer !== null || port === null) {
            consumer = Promise.resolve(this._mainConsumer?.snapshot() ?? null);
        } else {
            consumer = new Promise<PortAudioConsumerStats | null>(resolve => {
                this._consumerStatsWaiters.push(resolve);
                port.postMessage({
                    cmd: 'alphasynth.transport.stats'
                } satisfies WebTransportSetupMessage);
            });
        }
        const [w, c] = await Promise.all([worker, consumer]);
        return { mainPosted: this._posted, mainReceived: this._received, worker: w, consumer: c };
    }

    /** Terminates the worker, disconnects and ends the node, then closes an owned context. Idempotent. */
    destroy(): void {
        if (this._lifetime.destroyed) {
            return;
        }
        this._lifetime.destroyed = true;
        this._clearSuspend();
        this._worker?.terminate();
        this._worker = null;
        this._node?.disconnect();
        if (this._mainConsumer !== null) {
            (this._node as ScriptProcessorNode).onaudioprocess = null;
        }
        const context = this._context;
        context?.removeEventListener('statechange', this._onContextStateChange);
        const ownedContext = this._ownsContext && context !== null && context.state !== 'closed' ? context : null;
        if (this._consumerPort !== null && this._mainConsumer === null) {
            WebAudioOutput._endProcessor(this._consumerPort, ownedContext);
        } else {
            this._consumerPort?.close();
            void ownedContext?.close();
        }
        this._node = null;
        this._mainConsumer = null;
        this._context = null;
        this.onMessage = null;
        this._queued = [];
        for (const w of this._statsWaiters) {
            w(null);
        }
        for (const w of this._consumerStatsWaiters) {
            w(null);
        }
        this._statsWaiters = [];
        this._consumerStatsWaiters = [];
    }

    /** Resumes the owned context for the processor to end, and closes it on the answer of the processor. */
    private static _endProcessor(port: MessagePort, ownedContext: AudioContext | null): void {
        const close = () => {
            port.close();
            // rejects when the context is closed already
            ownedContext?.close().catch(() => {});
        };
        port.onmessage = (e: MessageEvent<WebTransportStatsReply | WebTransportEndMessage>) => {
            if (e.data.cmd === 'alphasynth.transport.end') {
                close();
            }
        };
        port.postMessage({ cmd: 'alphasynth.transport.end' } satisfies WebTransportEndMessage);
        const resume = () => ownedContext?.resume().catch(close);
        // a suspend of the page would keep the processor from ending
        ownedContext?.addEventListener('statechange', () => ownedContext.state === 'suspended' && resume());
        resume();
    }

    private _post(msg: WebWorkerInboundMessage, transfer: Transferable[]): void {
        if (this._worker === null) {
            return;
        }
        this._posted++;
        this._worker.postMessage(msg, transfer);
    }

    private _onWorkerMessage(msg: WebWorkerOutboundMessage): void {
        this._received++;
        this._updateLatency();
        if (msg.cmd === 'alphasynth.transport.workerStats') {
            this._statsWaiters.shift()?.(msg);
            return;
        }
        if (msg.cmd === 'alphasynth.transport.consumerStats') {
            return;
        }
        if (msg.cmd === 'alphasynth.stateChanged' || msg.cmd === 'alphasynth.oneShotStarted') {
            if (msg.cmd === 'alphasynth.stateChanged') {
                this._mainPlaying = msg.isPlaying;
            } else {
                this._oneShotEnd = Math.max(this._oneShotEnd, performance.now() + msg.durationMs);
            }
            if (this._mainPlaying) {
                this._clearSuspend();
            } else {
                this._scheduleSuspend();
            }
        }
        this.onMessage?.(msg);
    }

    private _onConsumerControl(msg: WebTransportStatsReply): void {
        if (msg.cmd === 'alphasynth.transport.consumerStats') {
            this._consumerStatsWaiters.shift()?.(msg.stats);
        }
    }

    /**
     * Sends the context's output latency to the worker when it runs and the value changed by a millisecond or more.
     * Chromium reports an `outputLatency` of 0 for a moment after a resume; the last non-zero value stands in for it.
     */
    private _updateLatency(): void {
        const ctx = this._context;
        if (ctx === null || this._worker === null || ctx.state !== 'running') {
            return;
        }
        let outputLatency = ctx.outputLatency ?? 0;
        if (outputLatency > 0) {
            this._knownOutputLatency = outputLatency;
        } else {
            outputLatency = this._knownOutputLatency;
        }
        let latencyMs = (outputLatency + (ctx.baseLatency ?? 0)) * 1000;
        if (this._mode === WebOutputMode.ScriptProcessor) {
            // a ScriptProcessor plays the buffer it filled one buffer later
            latencyMs += (WebAudioOutput._scriptProcessorFrames / ctx.sampleRate) * 1000;
        }
        if (Math.abs(latencyMs - this._sentLatencyMs) < 1) {
            return;
        }
        this._sentLatencyMs = latencyMs;
        this._post({ cmd: 'alphasynth.setOutputLatency', latencyMs: latencyMs }, []);
        this.onMessage?.({ cmd: 'alphasynth.setOutputLatency', latencyMs: latencyMs });
    }

    /** Connects the node to `destination`, or to the context's own for null. */
    private _connect(destination: AudioNode | null): void {
        const node = this._node;
        if (node === null) {
            return;
        }
        const target = destination ?? this._context!.destination;
        const previous = this._target;
        if (target === previous) {
            return;
        }
        // throws for a node of another context, which leaves the previous connection
        node.connect(target);
        this._target = target;
        if (previous !== null) {
            node.disconnect(previous);
        }
    }

    private _resume(): void {
        this._clearSuspend();
        const ctx = this._context;
        if (ctx !== null && ctx.state !== 'running' && ctx.state !== 'closed') {
            // stays pending while the browser blocks audio, so the handler must not hold this output;
            // closing the context rejects it, in some browsers before the state changes
            const lifetime = this._lifetime;
            ctx.resume().catch((e: Error) => {
                if (!lifetime.destroyed && ctx.state !== 'closed') {
                    Logger.warning('WebAudioOutput', `context resume failed: ${e.message}`);
                }
            });
        }
    }

    private _scheduleSuspend(): void {
        if (!this._ownsContext || this._contextShared) {
            return;
        }
        this._clearSuspend();
        const oneShotLeft = Math.max(0, this._oneShotEnd - performance.now());
        this._suspendTimer = setTimeout(() => {
            this._suspendTimer = null;
            const ctx = this._context;
            if (ctx !== null && ctx.state === 'running') {
                void ctx.suspend();
            }
        }, WebAudioOutput._suspendDelayMs + oneShotLeft);
    }

    private _clearSuspend(): void {
        if (this._suspendTimer !== null) {
            clearTimeout(this._suspendTimer);
            this._suspendTimer = null;
        }
    }
}
