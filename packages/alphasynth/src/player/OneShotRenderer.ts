import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { ChannelTransposition } from '@coderline/alphasynth/player/ChannelTransposition';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiEvent, MidiFile, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import type { OneShotOptions } from '@coderline/alphasynth/player/OneShotOptions';

/**
 * Renders one-shot sounds (`playBeat`, `playNote`) into a single buffer, apart
 * from the song.
 *
 * {@link SynthWorkerHandler} keeps one instance between requests. It owns a
 * {@link Synthesizer} and a {@link MidiSequencer} of its own and plays from the
 * song synthesizer's sound banks ({@link Synthesizer.shareSoundBanks}), so the
 * song's voices, channels, programs and position are never touched. Every
 * {@link start} resets the synthesizer, applies the request's
 * {@link OneShotOptions} and the song synthesizer's engine settings (bank select
 * mode, interpolation, master tuning), so nothing carries over between requests;
 * the host's reverb and chorus type are forwarded when they change.
 * Mute, solo, metronome, count-in, loop and playback range do not apply.
 *
 * The buffer holds the MIDI duration plus the release tail: rendering ends once
 * the tail stayed below −80 dB for {@link SilenceFrames} frames, at
 * {@link TailLimitSeconds} of tail or at {@link LengthLimitSeconds} in total;
 * a cut at a limit fades out over 20 ms. The buffer is allocated by
 * {@link start}, once per request; {@link renderSlice} allocates nothing.
 *
 * @internal
 */
export class OneShotRenderer {
    /** Longest release tail after the MIDI duration, in seconds. */
    static readonly TailLimitSeconds: number = 3;
    /** Longest one-shot, in seconds. */
    static readonly LengthLimitSeconds: number = 10;
    /** Peak level (linear, −80 dB) below which the tail counts as silent. */
    static readonly SilenceThreshold: number = 0.0001;
    /** Consecutive silent tail frames that end the one-shot. */
    static readonly SilenceFrames: number = 2048;
    private static readonly _cutFadeSeconds: number = 0.02;
    /** Frames per block, matching `Synthesizer`'s internal ControlBlockSize; a note starts less than one block early. */
    private static readonly _block: number = 64;

    private readonly _source: Synthesizer;
    private readonly _synth: Synthesizer;
    private readonly _sequencer: MidiSequencer = new MidiSequencer();
    private readonly _transposition: ChannelTransposition = new ChannelTransposition();
    private readonly _scratch: Float32Array = new Float32Array(OneShotRenderer._block * 2);

    private _buffer: Float32Array | null = null;
    private _capacityFrames: number = 0;
    private _frames: number = 0;
    private _tailFrames: number = 0;
    private _tailLimitFrames: number = 0;
    private _quietFrames: number = 0;
    private _sequenceEnded: boolean = false;
    private _rendering: boolean = false;

    /**
     * @param source The song synthesizer whose sound banks and engine settings the one-shots use.
     */
    constructor(source: Synthesizer) {
        this._source = source;
        this._synth = new Synthesizer(source.sampleRate);
        this._synth.shareSoundBanks(source);
        this._sequencer.setTransposition(this._transposition);
    }

    /** Whether a request is being rendered. */
    get isRendering(): boolean {
        return this._rendering;
    }

    /** Whether the last request finished rendering and its buffer was not taken yet. */
    get isComplete(): boolean {
        return !this._rendering && this._buffer !== null;
    }

    /** Frames rendered for the current request. */
    get frames(): number {
        return this._frames;
    }

    /**
     * Starts rendering a request, replacing the one before.
     *
     * @param portCount Number of 16-channel ports the events address.
     */
    start(
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number,
        portCount: number,
        options: OneShotOptions
    ): void {
        const synth = this._synth;
        const ports = portCount < 1 ? 1 : portCount;
        if (synth.portCount !== ports) {
            synth.portCount = ports;
        }
        synth.reset();
        synth.startMasterRamp(1.0, 0);
        synth.setBankSelectMode(this._source.bankSelectMode);
        synth.setInterpolationMode(this._source.interpolationMode);
        synth.setMasterTuning(this._source._masterTuningCents);
        synth.setMasterVolume(options.masterVolume);
        const channels = ports * SynthConstants.MidiChannelsPerPort;
        for (let ch = 0; ch < channels; ch++) {
            synth.setMixVolume(ch, options.channelVolumes.get(ch) ?? 1);
            synth.setProgramOverride(ch, options.channelPrograms.get(ch) ?? -1);
            synth.setPanOverride(ch, options.channelPans.get(ch) ?? -1);
        }
        this._transposition.setSong(options.channelTranspositions);

        const midiFile: MidiFile = {
            format: 0,
            ticksPerBeat: ticksPerBeat,
            tempoMap: tempoMap,
            timeSigMap: timeSigMap,
            events: events,
            // A sequence of zero ticks never reports its end.
            durationTicks: durationTicks > 0 ? durationTicks : 1,
            portCount: ports
        };
        const sequencer = this._sequencer;
        sequencer.load(midiFile, synth.sampleRate);
        sequencer.setPlaybackSpeed(options.playbackSpeed);
        sequencer.play();

        const block = OneShotRenderer._block;
        const rate = synth.sampleRate;
        const durationFrames = Math.ceil(sequencer.durationSamples / sequencer.playbackSpeed);
        this._tailLimitFrames = Math.ceil(OneShotRenderer.TailLimitSeconds * rate);
        let capacity = Math.min(
            durationFrames + this._tailLimitFrames,
            Math.ceil(OneShotRenderer.LengthLimitSeconds * rate)
        );
        capacity = Math.floor(capacity / block) * block;
        this._capacityFrames = capacity;
        this._buffer = new Float32Array(capacity * 2);
        this._frames = 0;
        this._tailFrames = 0;
        this._quietFrames = 0;
        this._sequenceEnded = false;
        this._rendering = true;
    }

    /**
     * Renders up to `maxFrames` further frames of the current request.
     *
     * @returns `true` when the request is complete.
     */
    renderSlice(maxFrames: number): boolean {
        const buffer = this._buffer;
        if (!this._rendering || buffer === null) {
            return this.isComplete;
        }
        const block = OneShotRenderer._block;
        const scratch = this._scratch;
        let rendered = 0;
        while (rendered < maxFrames) {
            if (this._frames + block > this._capacityFrames) {
                this._finish(true);
                break;
            }
            if (!this._sequenceEnded && this._sequencer.advance(this._synth, block)) {
                this._sequenceEnded = true;
            }
            this._synth.synthesize(scratch);
            let peak = 0;
            const offset = this._frames * 2;
            for (let i = 0; i < block * 2; i++) {
                const s = scratch[i];
                buffer[offset + i] = s;
                const a = s < 0 ? -s : s;
                if (a > peak) {
                    peak = a;
                }
            }
            this._frames += block;
            rendered += block;
            if (this._sequenceEnded) {
                this._tailFrames += block;
                this._quietFrames = peak < OneShotRenderer.SilenceThreshold ? this._quietFrames + block : 0;
                if (this._quietFrames >= OneShotRenderer.SilenceFrames) {
                    this._finish(false);
                    break;
                }
                if (this._tailFrames >= this._tailLimitFrames) {
                    this._finish(true);
                    break;
                }
            }
        }
        return this.isComplete;
    }

    /**
     * Hands the buffer of the completed request to the caller: interleaved stereo,
     * {@link frames} frames valid. The renderer keeps no reference to it.
     */
    takeSamples(): Float32Array {
        const buffer = this._buffer!;
        this._buffer = null;
        return buffer;
    }

    /** Selects the GS reverb type of the one-shots (-1 = off), like the host setting of the song. */
    setReverbType(type: number): void {
        this._synth.setReverbType(type);
    }

    /** Selects the GS chorus type of the one-shots (-1 = off), like the host setting of the song. */
    setChorusType(type: number): void {
        this._synth.setChorusType(type);
    }

    /** Drops the current request and silences the synthesizer. */
    cancel(): void {
        this._rendering = false;
        this._buffer = null;
        this._frames = 0;
        this._synth.reset();
    }

    /** Releases the synthesizer; the shared sound banks stay with the song synthesizer. */
    release(): void {
        this._rendering = false;
        this._buffer = null;
        this._synth.destroy();
    }

    private _finish(cut: boolean): void {
        this._rendering = false;
        if (!cut) {
            return;
        }
        const buffer = this._buffer!;
        const fade = Math.min(this._frames, Math.round(OneShotRenderer._cutFadeSeconds * this._synth.sampleRate));
        const start = this._frames - fade;
        for (let i = 0; i < fade; i++) {
            const gain = 1 - (i + 1) / fade;
            buffer[(start + i) * 2] *= gain;
            buffer[(start + i) * 2 + 1] *= gain;
        }
    }
}
