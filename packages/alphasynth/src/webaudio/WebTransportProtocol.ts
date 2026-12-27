import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import type { PortAudioConsumerStats } from '@coderline/alphasynth/webaudio/PortAudioConsumer';

/**
 * Messages that set up the web audio transport (main thread → worker, main
 * thread → audio consumer). Control traffic afterwards uses
 * {@link AlphaSynthWorkerMessage}.
 *
 * @internal
 */
export type WebTransportSetupMessage =
    | {
          /** main → worker: start the engine at `sampleRate`, render into chunks posted on `port`. */
          cmd: 'alphasynth.transport.initialize';
          sampleRate: number;
          port: MessagePort;
          chunkFrames: number;
          chunkCount: number;
      }
    | {
          /** main → audio consumer (worklet or ScriptProcessor): the worker end of the chunk channel. */
          cmd: 'alphasynth.transport.connect';
          port: MessagePort;
      }
    | {
          /** main → worker or audio consumer: request transport counters (answered with {@link WebTransportStatsReply}). */
          cmd: 'alphasynth.transport.stats';
      };

/**
 * main → AudioWorklet consumer: end the processor, answered with the same message when it ends.
 *
 * @internal
 */
export type WebTransportEndMessage = {
    cmd: 'alphasynth.transport.end';
};

/**
 * Transport counters, answered to `alphasynth.transport.stats`.
 *
 * @internal
 */
export type WebTransportStatsReply =
    | {
          /** worker → main: messages the worker posted/received (sink port and main scope). */
          cmd: 'alphasynth.transport.workerStats';
          sinkPosted: number;
          sinkReceived: number;
          mainPosted: number;
          mainReceived: number;
      }
    | {
          /** audio consumer → main. */
          cmd: 'alphasynth.transport.consumerStats';
          stats: PortAudioConsumerStats;
      };

/**
 * Messages on the direct worker ↔ consumer `MessagePort`.
 *
 * Chunk buffers are transferred, never copied: the worker owns a fixed pool,
 * a posted chunk belongs to the consumer until it comes back in a `return`,
 * so the pool size bounds the buffered audio and every returned chunk is a
 * credit for the renderer. Reports (`epoch`, `played`) describe the
 * consumer's state at the time of posting.
 *
 * @internal
 */
export type WebTransportPortMessage =
    | {
          /** worker → consumer: `frames` interleaved stereo frames of `epoch`. */
          t: 'chunk';
          epoch: number;
          frames: number;
          buffer: ArrayBuffer;
      }
    | {
          /** worker → consumer: drop audio of older epochs after fading over `fadeFrames`. */
          t: 'flush';
          epoch: number;
          fadeFrames: number;
      }
    | {
          /**
           * worker → consumer: play `frames` interleaved stereo frames once on top of
           * the song (`ISynthAudioSink.playOneShot`); a one-shot still sounding fades
           * out over `fadeFrames`. Outside the pool, the epochs and the reports.
           */
          t: 'oneShot';
          buffer: ArrayBuffer;
          frames: number;
          fadeFrames: number;
      }
    | {
          /** consumer → worker: a chunk back to the pool, plus a position report. */
          t: 'return';
          buffer: ArrayBuffer;
          epoch: number;
          played: number;
      }
    | {
          /**
           * consumer → worker: a flush completed. `prevPlayed` is the final frame
           * count of `prevEpoch` (including the fade); `epoch` starts at `played`.
           */
          t: 'flushed';
          prevEpoch: number;
          prevPlayed: number;
          epoch: number;
          played: number;
      };

/**
 * Any message a web worker running the synthesis host accepts.
 *
 * @internal
 */
export type WebWorkerInboundMessage = AlphaSynthWorkerMessage | WebTransportSetupMessage;

/**
 * Any message a web worker running the synthesis host posts to the main thread.
 *
 * @internal
 */
export type WebWorkerOutboundMessage = AlphaSynthWorkerMessage | WebTransportStatsReply;

/**
 * The subset of a `DedicatedWorkerGlobalScope` the synthesis host needs.
 *
 * @internal
 */
export interface ISynthWorkerScope {
    postMessage(message: WebWorkerOutboundMessage): void;
    addEventListener(type: 'message', listener: (ev: MessageEvent<WebWorkerInboundMessage>) => void): void;
}
