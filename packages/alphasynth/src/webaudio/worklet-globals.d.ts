/**
 * Minimal AudioWorklet global scope type declarations.
 *
 * Only the subset used by `synth-processor.ts` is declared here to avoid
 * pulling in the full DOM lib (which conflicts with the Worker global scope
 * used by `synth-worker.ts` in the same project).
 */

declare const sampleRate: number;

declare class AudioWorkletProcessor {
    readonly port: MessagePort;
    constructor();
    process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean;
}

declare function registerProcessor(name: string, processorCtor: new () => AudioWorkletProcessor): void;

/** Context time (seconds) of the current render quantum. */
declare const currentTime: number;
