import type { ISynthAudioSink } from '@coderline/alphasynth/player/ISynthAudioSink';
import type { ISynthOutput } from '@coderline/alphatab/synth/ISynthOutput';
import type { InProcessSynthPlayerOutput } from '@coderline/alphatab/synth/player/InProcessSynthPlayerOutput';

/**
 * An audio sink feeding an alphaTab {@link ISynthOutput} through its sample protocol:
 * on every `sampleRequest` of the output the handler renders one chunk into the sink,
 * which hands it to `addSamples` (an empty array when nothing plays). The frames the
 * output reports through `samplesPlayed` go back to the handler as played frames of the
 * current epoch, at most as many as were handed over in it.
 *
 * A flush drops the staged frames, calls `resetSamples` on the output and reports the
 * end of the old epoch and the start of the new one, so a pause completes without a
 * consumer-side fade. Rendering runs in the thread that fires `sampleRequest`; the sink
 * is not thread-safe.
 * @internal
 */
export class SynthOutputAudioSink implements ISynthAudioSink {
    /** Frames handed to the output per sample request: 32 blocks of 64 frames. */
    public static readonly ChunkFrames: number = 2048;

    private readonly _output: ISynthOutput;
    private readonly _staging: Float32Array = new Float32Array(SynthOutputAudioSink.ChunkFrames * 2);
    private readonly _unsubscribe: (() => void)[] = [];
    private _host: InProcessSynthPlayerOutput | null = null;
    private _staged: number = 0;
    private _epoch: number = 0;
    private _sent: number = 0;
    private _played: number = 0;

    public constructor(output: ISynthOutput) {
        this._output = output;
    }

    /**
     * Starts serving the sample requests of the output with the handler of `host`.
     */
    public attach(host: InProcessSynthPlayerOutput): void {
        this._host = host;
        this._unsubscribe.push(
            this._output.sampleRequest.on(() => {
                this._onSampleRequest();
            })
        );
        this._unsubscribe.push(
            this._output.samplesPlayed.on((frames: number) => {
                this._onSamplesPlayed(frames);
            })
        );
    }

    /**
     * Stops serving the output; later requests and reports are ignored.
     */
    public detach(): void {
        this._host = null;
        for (const unsubscribe of this._unsubscribe) {
            unsubscribe();
        }
        this._unsubscribe.splice(0, this._unsubscribe.length);
    }

    public get writableFrames(): number {
        return SynthOutputAudioSink.ChunkFrames - this._staged;
    }

    public write(samples: Float32Array, frames: number): void {
        const offset = this._staged * 2;
        const count = frames * 2;
        for (let i = 0; i < count; i++) {
            this._staging[offset + i] = samples[i];
        }
        this._staged += frames;
    }

    public commit(): void {}

    public flush(_fadeFrames: number): number {
        const oldEpoch = this._epoch;
        const oldPlayed = this._played;
        this._epoch++;
        this._staged = 0;
        this._sent = 0;
        this._played = 0;
        this._output.resetSamples();
        const host = this._host;
        if (host !== null) {
            host.onSamplesPlayed(oldEpoch, oldPlayed);
            host.onSamplesPlayed(this._epoch, 0);
        }
        return this._epoch;
    }

    private _onSampleRequest(): void {
        const host = this._host;
        if (host === null) {
            return;
        }
        host.requestRender();
        const frames = this._staged;
        const samples = new Float32Array(frames * 2);
        for (let i = 0; i < samples.length; i++) {
            samples[i] = this._staging[i];
        }
        this._staged = 0;
        this._sent += frames;
        this._output.addSamples(samples);
    }

    private _onSamplesPlayed(frames: number): void {
        const host = this._host;
        if (host === null || frames <= 0) {
            return;
        }
        this._played = Math.min(this._played + frames, this._sent);
        host.onSamplesPlayed(this._epoch, this._played);
    }
}
