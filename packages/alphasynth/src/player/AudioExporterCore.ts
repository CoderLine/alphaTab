import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { ISynthesizer } from '@coderline/alphasynth/core/playback/ISynthesizer';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import type { AudioExportChunk } from '@coderline/alphasynth/player/AudioExportChunk';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import { ChannelTransposition } from '@coderline/alphasynth/player/ChannelTransposition';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiEvent, MidiFile, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { TickSampleConverter } from '@coderline/alphasynth/player/TickSampleConverter';

/**
 * Synchronous offline render core. Wraps a dedicated `Synthesizer` and
 * `MidiSequencer`, isolated from the live-playback state.
 *
 * Lifecycle:
 * 1. `loadSoundBanks(buffers)` — register one or more SF2/SF3 buffers.
 * 2. `loadMidi(...)` — load the tick-based MIDI stream into the sequencer.
 * 3. `applyOptions()` — fold the `AudioExportOptions` into the synth (master
 *    volume, metronome volume, channel volumes + transpositions, playback
 *    range). Computes the sample boundary once so `render` does not re-check
 *    the range every block.
 * 4. `render(samplesRequested)` — pull the next chunk; returns `null` when
 *    finished.
 * 5. `destroy()` — release synth/bank resources.
 *
 * Purely synchronous and transpilable. Both `WavExporter` and the worker's
 * `exporter.*` handlers drive this core; no duplicated render logic.
 *
 * @public
 */
export class AudioExporterCore {
    /**
     * Render block size — matches `Synthesizer`'s internal ControlBlockSize.
     * @internal
     */
    // biome-ignore lint/style/useNamingConvention: leading underscore marks the @internal contract
    public static readonly _blockSize: number = 64;

    private readonly _options: AudioExportOptions;
    private readonly _vorbisDecoder: IOggVorbisDecoder | null;
    private readonly _synth: Synthesizer;
    private readonly _sequencer: MidiSequencer;
    private readonly _scratch: Float32Array;

    /** Final song-sample boundary — end of playback range or end of song. */
    private _endSample: number = 0;
    /** Start sample (from the playback range, 0 otherwise). */
    private _startSample: number = 0;
    private _endTick: number = 0;
    private _ticksPerBeat: number = 480;
    private _endTimeMs: number = 0;
    /** Backing-track clock in ms at the start of the next block; only advanced with sync points. */
    private _syncClockMs: number = 0;
    private _finished: boolean = false;
    private _destroyed: boolean = false;
    private _midiLoaded: boolean = false;
    private _eventsRef: Array<MidiEvent> = [];

    constructor(options: AudioExportOptions, vorbisDecoder: IOggVorbisDecoder | null) {
        this._options = options;
        this._vorbisDecoder = vorbisDecoder;
        this._synth = new Synthesizer(options.sampleRate);
        this._sequencer = new MidiSequencer();
        this._scratch = new Float32Array(AudioExporterCore._blockSize * 2);
        this._synth.portCount = options.portCount > 0 ? options.portCount : 1;
        this._synth.setBankSelectMode(options.bankSelectMode);
    }

    /**
     * Loads the given SF2/SF3 `ArrayBuffer`s into the isolated synth. Must be
     * called before `loadMidi`. Each buffer becomes a separate bank; the
     * most-recently-loaded bank wins preset lookup.
     */
    loadSoundBanks(buffers: Array<ArrayBuffer>): void {
        for (let i = 0; i < buffers.length; i++) {
            this._synth.loadSoundBank(buffers[i]);
        }
    }

    /**
     * Loads MIDI data into the isolated sequencer. Also decodes SF3 presets
     * referenced by the MIDI if a Vorbis decoder was supplied to the
     * constructor.
     */
    loadMidi(
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number
    ): void {
        this._eventsRef = events;
        const midiFile: MidiFile = {
            format: 0,
            ticksPerBeat: ticksPerBeat,
            tempoMap: tempoMap,
            timeSigMap: timeSigMap,
            events: events,
            durationTicks: durationTicks,
            portCount: this._options.portCount > 0 ? this._options.portCount : 1
        };

        if (this._vorbisDecoder !== null) {
            AudioExporterCore._decodeSf3Presets(
                this._synth,
                midiFile,
                midiFile.portCount,
                this._options.bankSelectMode,
                this._vorbisDecoder
            );
        }

        this._sequencer.load(midiFile, this._options.sampleRate);
        this._synth.setTempo(TickSampleConverter.sanitizeMicrosecondsPerBeat(tempoMap[0].microsecondsPerBeat));
        const timeSig = timeSigMap.length > 0 ? timeSigMap[0] : null;
        this._synth.setTimeSignature(
            timeSig !== null ? timeSig.numerator : 4,
            timeSig !== null ? timeSig.denominatorPow : 2,
            24,
            8
        );
        this._synth.resetMetronomePosition();
        this._endTick = durationTicks;
        this._ticksPerBeat = ticksPerBeat;
        this._endTimeMs = (this._sequencer.durationSamples / this._options.sampleRate) * 1000;
        this._midiLoaded = true;
    }

    /**
     * Folds the options into the synth and sequencer. Must be called after
     * `loadMidi`. Computes the sample boundary once; `render` tests against
     * `_endSample` rather than re-evaluating the playback range per block.
     */
    applyOptions(): void {
        if (!this._midiLoaded) {
            return;
        }

        this._synth.setMasterVolume(this._options.masterVolume);
        this._synth.setMetronomeVolume(this._options.metronomeVolume);
        // Forward the live-synth master-level settings so exported audio
        // carries the same reverb/chorus character and pitch offset as
        // playback. These fields were added alongside the other master
        // settings so the isolated exporter does not silently drift to the
        // raw-synth defaults.
        this._synth.setReverbType(this._options.reverbType);
        this._synth.setChorusType(this._options.chorusType);
        this._synth.setMasterTuning(this._options.masterTuning);

        const volumes = this._options.channelVolume;
        for (const [ch, vol] of volumes) {
            this._synth.setMixVolume(ch, vol);
        }
        const transposition = new ChannelTransposition();
        transposition.setSong(this._options.channelTransposition);
        this._sequencer.setTransposition(transposition);

        const converter = this._sequencer.converter;
        let startSample = 0;
        let endSample = this._sequencer.durationSamples;
        const range = this._options.playbackRange;
        if (range !== null && converter !== null) {
            startSample = converter.ticksToSamples(range.startTick);
            if (range.endTick > 0) {
                endSample = converter.ticksToSamples(range.endTick);
            }
            this._sequencer.seek(range.startTick, this._synth);
        }
        this._startSample = startSample;
        this._endSample = endSample;

        // Forward the per-export speed multiplier to the sequencer. The
        // sequencer scales `_samplesPerTick` so `advance(blockSize)` advances
        // `blockSize × speed` song-samples per iteration — effectively
        // rendering `speed×`-fast audio in less wall-clock output time. The
        // render loop's fixed `_blockSize = 64` stays unchanged; only the
        // song-time step per block scales. `_endSample` / `_endTimeMs` stay
        // in song-sample / song-ms units; the render loop's range check
        // derives the current song-sample from `_sequencer.currentSample` so
        // it works at any speed.
        this._sequencer.setPlaybackSpeed(this._options.playbackSpeed);
        this._applySyncPoints(startSample);

        this._sequencer.play();
        this._synth.startMasterRamp(1.0, 0);
    }

    /**
     * Installs the sync points and moves the export clock to the backing-track
     * time of the first rendered sample. The reported end time becomes the last
     * sync point's time plus the remaining ticks at its tempo (the whole backing
     * track, also with a playback range, which only bounds the rendered part).
     */
    private _applySyncPoints(startSample: number): void {
        const points = this._options.syncPoints;
        if (points.length === 0) {
            return;
        }
        this._sequencer.setSyncPoints(points);
        const sorted = this._sequencer.syncPoints;
        const last = sorted[sorted.length - 1];
        let endMs = last.syncTime;
        const remainingTicks = this._endTick - last.synthTick;
        if (remainingTicks > 0 && last.syncBpm > 0) {
            endMs += (remainingTicks / this._ticksPerBeat) * (60000 / last.syncBpm);
        }
        this._sequencer.setBackingTrackDurationMs(endMs);
        this._endTimeMs = endMs;
        this._syncClockMs = this._sequencer.synthTimeToSyncTimeMs((startSample / this._options.sampleRate) * 1000);
    }

    /**
     * Sets the song speed for the next block so the song position follows the
     * sync-point map: the song time the map assigns to the block's end minus
     * the current song time, spread over the block.
     */
    private _updateSyncSpeed(blockMs: number): void {
        const songNowMs = (this._sequencer.currentSample / this._options.sampleRate) * 1000;
        const songNextMs = this._sequencer.syncTimeToSynthTimeMs(this._syncClockMs + blockMs);
        this._sequencer.setPlaybackSpeed((songNextMs - songNowMs) / blockMs);
    }

    /**
     * Renders the next chunk of up to `samplesRequested` frames (stereo). The
     * returned chunk is a freshly-allocated interleaved stereo buffer. Returns
     * `null` when the playback range / song has been fully rendered.
     */
    render(samplesRequested: number): AudioExportChunk | null {
        if (this._destroyed || this._finished || !this._midiLoaded) {
            return null;
        }
        if (samplesRequested <= 0) {
            return null;
        }

        const converter = this._sequencer.converter;
        // Chunk `currentTick` / `currentTimeMs` report the START song-position
        // of the region being rendered — read directly from the sequencer so
        // the values are correct at any `playbackSpeed` (the sequencer tracks
        // song-samples internally and scales advance() by speed).
        const startSongSample = this._sequencer.currentSample;
        const startTick = converter !== null ? converter.samplesToTicks(startSongSample) : 0;
        const syncPointsActive = this._options.syncPoints.length > 0;
        const startTimeMs = syncPointsActive ? this._syncClockMs : (startSongSample / this._options.sampleRate) * 1000;
        const blockClockMs =
            ((AudioExporterCore._blockSize * 1000) / this._options.sampleRate) * this._options.playbackSpeed;

        const blockSize = AudioExporterCore._blockSize;
        // Round up to a block multiple so the interleave loop does not have to
        // handle partial tail blocks.
        const roundedSamples =
            samplesRequested % blockSize === 0
                ? samplesRequested
                : samplesRequested + (blockSize - (samplesRequested % blockSize));

        const buffer = new Float32Array(roundedSamples * 2);
        let pos = 0;

        while (pos < roundedSamples) {
            // Range end: stop generating further blocks. Compare against the
            // sequencer's song-sample position so the check is accurate under
            // any `playbackSpeed` (the sequencer advances `blockSize × speed`
            // song-samples per iteration).
            if (this._endSample > 0 && this._sequencer.currentSample >= this._endSample) {
                this._finished = true;
                break;
            }
            if (syncPointsActive) {
                this._updateSyncSpeed(blockClockMs);
                this._syncClockMs += blockClockMs;
            }
            const done = this._sequencer.advance(this._synth, blockSize);
            this._synth.synthesize(this._scratch);
            for (let i = 0; i < blockSize; i++) {
                buffer[(pos + i) * 2] = this._scratch[i * 2];
                buffer[(pos + i) * 2 + 1] = this._scratch[i * 2 + 1];
            }
            pos += blockSize;
            if (done) {
                this._finished = true;
                break;
            }
        }

        if (pos === 0) {
            // Already past the end when render was called.
            return null;
        }

        // Truncate to the actual rendered length.
        const actual = pos < roundedSamples ? buffer.slice(0, pos * 2) : buffer;
        const chunk: AudioExportChunk = {
            samples: actual,
            currentTimeMs: startTimeMs,
            endTimeMs: this._endTimeMs,
            currentTick: startTick,
            nextTick: converter !== null ? converter.samplesToTicks(this._sequencer.currentSample) : 0,
            endTick: this._endTick
        };
        return chunk;
    }

    /** True after the last chunk has been produced or the core was destroyed. */
    get isFinished(): boolean {
        return this._finished;
    }

    /**
     * Releases the underlying `Synthesizer` (kills voices, removes banks).
     * Subsequent `render` calls return `null`.
     */
    destroy(): void {
        if (this._destroyed) {
            return;
        }
        this._destroyed = true;
        this._finished = true;
        this._synth.destroy();
    }

    /**
     * Scans MIDI events for all (bank, program) pairs used across channels and
     * decodes the corresponding SF3 samples. Also decodes the default preset
     * for each port's channel 9 (percussion). Lifted from the legacy
     * `WavExporter._decodeSf3Presets` so the worker and the WAV exporter share
     * one implementation.
     */
    private static _decodeSf3Presets(
        synth: ISynthesizer,
        midiFile: MidiFile,
        portCount: number,
        bankSelectMode: BankSelectMode,
        decoder: IOggVorbisDecoder
    ): void {
        const channelCount = portCount * 16;
        const banks = new Int32Array(channelCount);
        const bankMsb = new Int32Array(channelCount);
        const bankLsb = new Int32Array(channelCount);
        const percussion = new Uint8Array(channelCount);
        const programs = new Int32Array(channelCount);
        const decoded = new Set<number>();

        for (let port = 0; port < portCount; port++) {
            const percChannel = port * 16 + 9;
            if (percChannel < channelCount) {
                banks[percChannel] = 128;
                percussion[percChannel] = 1;
                const key = 128 * 256 + 0;
                if (!decoded.has(key)) {
                    decoded.add(key);
                    const req = new SampleDecodeRequest();
                    req.midiBank = 128;
                    req.midiProgram = 0;
                    synth.decodeSamples(req, decoder);
                }
            }
        }

        for (const ev of midiFile.events) {
            if (ev.channel < 0 || ev.channel >= channelCount) {
                continue;
            }
            if (ev.type === 'controlChange' && (ev.cc === 0 || ev.cc === 32)) {
                if (ev.cc === 0) {
                    bankMsb[ev.channel] = ev.value;
                } else {
                    bankLsb[ev.channel] = ev.value;
                }
                if (percussion[ev.channel] === 0) {
                    banks[ev.channel] = Channel.melodicBank(bankSelectMode, bankMsb[ev.channel], bankLsb[ev.channel]);
                }
            } else if (ev.type === 'programChange') {
                programs[ev.channel] = ev.program;
                const bank = banks[ev.channel];
                const key = bank * 256 + ev.program;
                if (!decoded.has(key)) {
                    decoded.add(key);
                    const req = new SampleDecodeRequest();
                    req.midiBank = bank;
                    req.midiProgram = ev.program;
                    synth.decodeSamples(req, decoder);
                }
            } else if (ev.type === 'percussionMode' && ev.mode !== 0) {
                banks[ev.channel] = 128;
                percussion[ev.channel] = 1;
                const key = 128 * 256 + programs[ev.channel];
                if (!decoded.has(key)) {
                    decoded.add(key);
                    const req = new SampleDecodeRequest();
                    req.midiBank = 128;
                    req.midiProgram = programs[ev.channel];
                    synth.decodeSamples(req, decoder);
                }
            }
        }

        const channelsWithNotes = new Set<number>();
        for (const ev of midiFile.events) {
            if (ev.type === 'noteOn' && ev.velocity > 0) {
                channelsWithNotes.add(ev.channel);
            }
        }
        for (const ch of channelsWithNotes) {
            const bank = banks[ch];
            const prog = programs[ch];
            const key = bank * 256 + prog;
            if (!decoded.has(key)) {
                decoded.add(key);
                const req = new SampleDecodeRequest();
                req.midiBank = bank;
                req.midiProgram = prog;
                synth.decodeSamples(req, decoder);
            }
        }
    }

    /**
     * Sample-rate of the isolated synth (mirrors the option).
     */
    get sampleRate(): number {
        return this._options.sampleRate;
    }

    /** Start sample derived from the playback range (0 when none). */
    get startSample(): number {
        return this._startSample;
    }

    /** End sample boundary derived from the playback range or song duration. */
    get endSample(): number {
        return this._endSample;
    }

    /** Reference to the events handed to `loadMidi` (for tests). */
    get events(): Array<MidiEvent> {
        return this._eventsRef;
    }

    /**
     * Exposes the backing `Synthesizer` so legacy callers (e.g.
     * `WavExportConfigurator`) can apply synth-level settings that are not
     * part of `AudioExportOptions`. New code should add fields to the options
     * record instead of using this.
     */
    get synth(): ISynthesizer {
        return this._synth;
    }
}
