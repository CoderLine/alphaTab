import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import { Logger } from '@coderline/alphasynth/player/Logger';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { ConsoleLogger } from '@coderline/alphasynth/webaudio/ConsoleLogger';
import { PortAudioSink } from '@coderline/alphasynth/webaudio/PortAudioSink';
import type {
    ISynthWorkerScope,
    WebWorkerInboundMessage,
    WebWorkerOutboundMessage
} from '@coderline/alphasynth/webaudio/WebTransportProtocol';

/**
 * Hosts a {@link SynthWorkerHandler} in a Web Worker.
 *
 * Waits for `alphasynth.transport.initialize` (sample rate + the port to the
 * audio consumer), then renders into a {@link PortAudioSink} on that port and
 * forwards all other messages to the handler. The handler's clock reads
 * `performance.timeOrigin + performance.now()`, the clock the page observes
 * media times on. Install it from any worker
 * script, so hosts (alphaTab, bundler setups) control how the worker is
 * loaded; `alphaSynth.worker.ts` is the standalone entry.
 *
 * @internal
 */
export class SynthWorkerHost {
    /**
     * Wires the handler to `scope` (usually `self` of a dedicated worker).
     * @param vorbisDecoder  Decoder for SF3 banks; `null` makes SF3 loads fail
     *                       and keeps the decoder out of the bundle.
     * @returns The handler, for hosts that need direct access.
     */
    static install(scope: ISynthWorkerScope, vorbisDecoder: IOggVorbisDecoder | null = null): SynthWorkerHandler {
        Logger.log = new ConsoleLogger();
        const handler = new SynthWorkerHandler(vorbisDecoder);
        // one clock for the page and its workers (High Resolution Time), so the media line of the page applies here
        handler.clock = { now: () => performance.timeOrigin + performance.now() };
        let sink: PortAudioSink | null = null;
        // Yields through a message task: chained `setTimeout(0)` calls are clamped to
        // 4 ms each, which stretches sliced SF3 decoding and render bursts.
        const yieldChannel = new MessageChannel();
        const yielded: Array<() => void> = [];
        yieldChannel.port1.onmessage = () => {
            const callback = yielded.shift();
            if (callback !== undefined) {
                callback();
            }
        };
        let mainPosted = 0;
        let mainReceived = 0;
        const post = (m: WebWorkerOutboundMessage): void => {
            mainPosted++;
            scope.postMessage(m);
        };
        scope.addEventListener('message', (e: MessageEvent<WebWorkerInboundMessage>) => {
            mainReceived++;
            const msg = e.data;
            if (msg.cmd === 'alphasynth.transport.initialize') {
                const s = new PortAudioSink(msg.port, msg.chunkFrames, msg.chunkCount);
                s.onReport = (epoch: number, played: number) => handler.onSamplesPlayed(epoch, played);
                s.onCredit = () => handler.requestRender();
                sink = s;
                handler.init(s, msg.sampleRate, {
                    sendToMain: post,
                    scheduleMicrotask: (callback: () => void) => queueMicrotask(callback),
                    scheduleTimeout: (callback: () => void) => {
                        yielded.push(callback);
                        yieldChannel.port2.postMessage(null);
                    }
                });
                return;
            }
            if (msg.cmd === 'alphasynth.transport.stats') {
                post({
                    cmd: 'alphasynth.transport.workerStats',
                    sinkPosted: sink?.messagesPosted ?? 0,
                    sinkReceived: sink?.messagesReceived ?? 0,
                    mainPosted: mainPosted,
                    mainReceived: mainReceived
                });
                return;
            }
            if (msg.cmd === 'alphasynth.transport.connect') {
                return;
            }
            handler.handleMessage(msg);
        });
        return handler;
    }
}
