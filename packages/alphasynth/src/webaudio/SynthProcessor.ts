/// <reference path="./worklet-globals.d.ts" />
import { PortAudioConsumer } from '@coderline/alphasynth/webaudio/PortAudioConsumer';
import type {
    WebTransportPortMessage,
    WebTransportSetupMessage,
    WebTransportStatsReply
} from '@coderline/alphasynth/webaudio/WebTransportProtocol';

/**
 * AudioWorklet processor that plays the web transport's chunks through a
 * {@link PortAudioConsumer}.
 *
 * The processor class is created inside {@link register} because
 * `AudioWorkletProcessor` exists only in the `AudioWorkletGlobalScope`; importing
 * this module elsewhere is harmless. The main thread transfers the worker end
 * of the chunk channel with `alphasynth.transport.connect` on the node's port.
 *
 * @internal
 */
export class SynthProcessor {
    /** Processor name registered by the standalone `alphaSynth.worklet.ts` entry. */
    static readonly DefaultName: string = 'alphasynth-processor';

    /** Registers the processor under `name` in the current `AudioWorkletGlobalScope`. */
    static register(name: string): void {
        class Processor extends AudioWorkletProcessor {
            private _consumer: PortAudioConsumer | null = null;

            constructor() {
                super();
                this.port.onmessage = (e: MessageEvent<WebTransportSetupMessage>) => this._onControl(e.data);
            }

            private _onControl(msg: WebTransportSetupMessage): void {
                if (msg.cmd === 'alphasynth.transport.connect') {
                    const port = msg.port;
                    const consumer = new PortAudioConsumer(
                        (m: WebTransportPortMessage, transfer: Transferable[]) => port.postMessage(m, transfer),
                        () => currentTime
                    );
                    port.onmessage = (ev: MessageEvent<WebTransportPortMessage>) => consumer.receive(ev.data);
                    this._consumer = consumer;
                } else if (msg.cmd === 'alphasynth.transport.stats' && this._consumer !== null) {
                    const reply: WebTransportStatsReply = {
                        cmd: 'alphasynth.transport.consumerStats',
                        stats: this._consumer.snapshot()
                    };
                    this.port.postMessage(reply);
                }
            }

            override process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
                const out = outputs[0];
                if (this._consumer !== null && out.length > 0) {
                    const left = out[0];
                    this._consumer.render(left, out.length > 1 ? out[1] : left, left.length);
                }
                return true;
            }
        }
        registerProcessor(name, Processor);
    }
}
