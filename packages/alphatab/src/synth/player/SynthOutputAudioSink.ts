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
 *
 * One-shots are mixed into the frames handed over; while no song frames are staged, the
 * one-shot frames go out alone. They never add to the frames handed over in the epoch,
 * which bound the played frames reported, so they never move the position. A new
 * one-shot replaces the sounding one, which fades out.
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
    private _oneShot: Float32Array | null = null;
    private _oneShotFrames: number = 0;
    private _oneShotPos: number = 0;
    private _fadeOut: Float32Array | null = null;
    private _fadeOutPos: number = 0;
    private _fadeOutRemaining: number = 0;
    private _fadeOutTotal: number = 0;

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

    public playOneShot(samples: Float32Array, frames: number, fadeFrames: number): void {
        const current = this._oneShot;
        const left = this._oneShotFrames - this._oneShotPos;
        if (current !== null && left > 0 && fadeFrames > 0) {
            this._fadeOut = current;
            this._fadeOutPos = this._oneShotPos;
            this._fadeOutRemaining = Math.min(left, fadeFrames);
            this._fadeOutTotal = fadeFrames;
        } else {
            this._fadeOut = null;
            this._fadeOutRemaining = 0;
        }
        this._oneShot = frames > 0 ? samples : null;
        this._oneShotFrames = frames;
        this._oneShotPos = 0;
    }

    private _onSampleRequest(): void {
        const host = this._host;
        if (host === null) {
            return;
        }
        host.requestRender();
        const staged = this._staged;
        let frames = staged;
        if (frames === 0 && (this._oneShot !== null || this._fadeOut !== null)) {
            const oneShotLeft = this._oneShot !== null ? this._oneShotFrames - this._oneShotPos : 0;
            frames = Math.min(SynthOutputAudioSink.ChunkFrames, Math.max(oneShotLeft, this._fadeOutRemaining));
        }
        const samples = new Float32Array(frames * 2);
        for (let i = 0; i < staged * 2; i++) {
            samples[i] = this._staging[i];
        }
        this._mixOneShot(samples, frames);
        this._staged = 0;
        this._sent += staged;
        this._output.addSamples(samples);
    }

    private _mixOneShot(samples: Float32Array, frames: number): void {
        const fading = this._fadeOut;
        if (fading !== null) {
            const n = Math.min(frames, this._fadeOutRemaining);
            let src = this._fadeOutPos * 2;
            for (let k = 0; k < n; k++) {
                this._fadeOutRemaining--;
                const gain = this._fadeOutRemaining / this._fadeOutTotal;
                samples[k * 2] += fading[src] * gain;
                samples[k * 2 + 1] += fading[src + 1] * gain;
                src += 2;
            }
            this._fadeOutPos += n;
            if (this._fadeOutRemaining <= 0) {
                this._fadeOut = null;
            }
        }
        const oneShot = this._oneShot;
        if (oneShot !== null) {
            const n = Math.min(frames, this._oneShotFrames - this._oneShotPos);
            const src = this._oneShotPos * 2;
            for (let k = 0; k < n * 2; k++) {
                samples[k] += oneShot[src + k];
            }
            this._oneShotPos += n;
            if (this._oneShotPos >= this._oneShotFrames) {
                this._oneShot = null;
            }
        }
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
