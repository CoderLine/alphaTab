import type { CountInController } from '@coderline/alphasynth/core/metronome/CountInController';
import { MetronomeConfig } from '@coderline/alphasynth/core/metronome/MetronomeConfig';

/**
 * Autonomous beat clock for the metronome, operating on the percussion bank.
 *
 * Owns all timing state (tempo, time signature, sample accumulator) and fires
 * clicks at the correct sample positions inside `processBlock`. The synthesizer
 * calls `processBlock` once per control block; when a beat boundary is crossed
 * the generator invokes the pre-allocated `_onBeat` callback and notifies the
 * `CountInController` (if one is active).
 *
 * Tempo and time signature are set directly from MIDI meta event values so the
 * host never needs to convert units. Virtual channel 16 is reserved for
 * metronome voices so they cannot interfere with MIDI channels 0–15.
 *
 * @internal
 */
export class MetronomeGenerator {
    /**
     * Default MIDI channel index reserved for metronome voices in single-port mode.
     * For multi-port synthesizers the owning `Synthesizer` uses a dynamic
     * `_metronomeChannelIndex` instead.
     */
    static readonly VirtualChannel: number = 16;

    /** GM percussion bank used for metronome note lookups. */
    static readonly PercussionBank: number = 128;

    /** GM percussion program used for metronome note lookups. */
    static readonly PercussionProgram: number = 0;

    /** Time-signature and key-assignment config; always initialized with 4/4 defaults. */
    private readonly _config: MetronomeConfig;

    /**
     * Linear output gain for the metronome channel.
     * 0.0 (or below) disables beat generation entirely — `processBlock` returns
     * early without advancing the sample counter.
     */
    private _volume: number;

    /** MIDI tempo in microseconds per quarter note (FF 51 value). Default: 500 000 = 120 BPM. */
    private _tempo: number;

    /** Cached output sample rate; updated by `setTempo` and `setTimeSignature`. */
    private _sampleRate: number;

    /**
     * Pre-computed samples per beat. Derived from `_tempo`, `_config.beatUnit`, and
     * `_sampleRate`. See `_recomputeSamplesPerBeat` for the formula.
     */
    private _samplesPerBeat: number;

    /** Samples accumulated since the last beat boundary. */
    private _sampleCounter: number;

    /** 0-based beat index within the current bar (0 = down-beat). */
    private _currentBeat: number;

    /**
     * Callback invoked when a beat fires. Set by the owning `Synthesizer` to
     * allocate a percussion voice on the virtual metronome channel. Pre-allocated
     * in the synthesizer constructor so no closure objects are created at runtime.
     */
    private _onBeat: ((key: number, velocity: number) => void) | null;

    /**
     * Optional count-in controller notified on each beat via `onBeatTriggered`.
     * Set by the owning `Synthesizer` once at construction time.
     */
    private _countIn: CountInController | null;

    /**
     * @param sampleRate Host audio sample rate in Hz. Used for the initial
     *   `_samplesPerBeat` computation with default 4/4 at 120 BPM.
     */
    constructor(sampleRate: number = 44100) {
        this._config = new MetronomeConfig();
        this._volume = 0.0; // disabled until the host explicitly calls setVolume
        this._tempo = 500_000; // 120 BPM
        this._sampleRate = sampleRate;
        this._samplesPerBeat = 0;
        this._sampleCounter = 0;
        this._currentBeat = 0;
        this._onBeat = null;
        this._countIn = null;
        this._recomputeSamplesPerBeat();
    }

    /** Current `beatsPerBar` from the active time signature. */
    get beatsPerBar(): number {
        return this._config.beatsPerBar;
    }

    /**
     * Registers the pre-allocated note-trigger callback. Called once by the
     * owning `Synthesizer` in its constructor.
     *
     * @param callback Invoked with (key, velocity) when a beat fires and volume > 0.
     */
    setOnBeat(callback: (key: number, velocity: number) => void): void {
        this._onBeat = callback;
    }

    /**
     * Registers the count-in controller to be notified on each beat. Called once
     * by the owning `Synthesizer` in its constructor.
     *
     * @param ctrl The `CountInController` that tracks remaining count-in beats.
     */
    setCountIn(ctrl: CountInController): void {
        this._countIn = ctrl;
    }

    /**
     * Updates the tempo from a MIDI FF 51 meta event value.
     *
     * Does not reset the beat-clock accumulator so that mid-song tempo changes
     * remain phase-continuous. Recomputes `_samplesPerBeat` immediately.
     *
     * @param microsecondsPerQuarterNote MIDI tempo value. 500 000 = 120 BPM.
     * @param sampleRate                 Host audio sample rate in Hz.
     */
    setTempo(microsecondsPerQuarterNote: number, sampleRate: number): void {
        this._tempo = microsecondsPerQuarterNote;
        this._sampleRate = sampleRate;
        this._recomputeSamplesPerBeat();
    }

    /**
     * Updates the time signature from MIDI FF 58 meta event values.
     *
     * Resets the beat-in-bar counter to zero and re-generates the default
     * accent pattern when the numerator changes. If the current `accentPattern`
     * length already matches `numerator`, the pattern is preserved so that a
     * custom pattern set via `setAccentPattern` survives time-signature refresh.
     *
     * @param numerator      Beats per bar (e.g. 4, 3, 6).
     * @param denominatorExp Power-of-2 denominator exponent: 0=whole, 1=half,
     *                       2=quarter, 3=eighth. Actual denominator = 2^denominatorExp.
     * @param sampleRate     Host audio sample rate in Hz.
     */
    setTimeSignature(numerator: number, denominatorExp: number, sampleRate: number): void {
        this._config.beatsPerBar = numerator;
        this._config.beatUnit = 1 << denominatorExp; // 2^exp
        this._currentBeat = 0;
        this._sampleRate = sampleRate;
        // Rebuild default accent pattern when numerator changes; preserve custom ones.
        if (this._config.accentPattern.length !== numerator) {
            const pattern = new Int32Array(numerator);
            pattern[0] = 3; // strong
            for (let i = 1; i < numerator; i++) {
                pattern[i] = 1; // weak
            }
            this._config.accentPattern = pattern;
        }
        this._recomputeSamplesPerBeat();
    }

    /**
     * Replaces the per-beat accent pattern.
     *
     * The caller is responsible for ensuring `pattern.length === beatsPerBar`.
     * Values: 3 = strong, 2 = medium, 1 = weak. Copies the array so the caller
     * may safely reuse the buffer.
     *
     * @param pattern Accent levels per beat; length must match current `beatsPerBar`.
     */
    setAccentPattern(pattern: Int32Array): void {
        const arr = new Int32Array(pattern.length);
        for (let i = 0; i < pattern.length; i++) {
            arr[i] = pattern[i];
        }
        this._config.accentPattern = arr;
    }

    /**
     * Sets the metronome output volume.
     *
     * When `volume <= 0` the beat clock stops advancing entirely — no clicks
     * are generated and count-in beats do not accumulate.
     *
     * @param volume Linear gain factor. 0.0 = disabled, 1.0 = unity.
     */
    setVolume(volume: number): void {
        this._volume = volume;
    }

    /**
     * Resets the beat-clock accumulator and bar position so the next beat fires
     * on the first `processBlock` call.
     *
     * Setting `_sampleCounter = _samplesPerBeat` causes `remaining = 0` on the
     * next block, which immediately fires beat 0 (the down-beat). This aligns
     * beat 1 with sample 0 of the new playback position — critical when MIDI
     * notes also start at sample 0.
     *
     * Call when playback starts, the sequencer seeks, or a new MIDI is loaded.
     */
    resetPosition(): void {
        this._sampleCounter = this._samplesPerBeat;
        this._currentBeat = 0;
    }

    /**
     * Advances the beat clock by `blockSize` samples and fires any beats that
     * fall within the block.
     *
     * Returns immediately if `volume <= 0` or `_samplesPerBeat <= 0`. Handles
     * the rare case where multiple beats fall within a single block (very fast
     * tempos) by looping.
     *
     * @param blockSize Number of samples in the current processing block.
     */
    processBlock(blockSize: number): void {
        if (this._volume <= 0 || this._samplesPerBeat <= 0) {
            return;
        }

        const remaining = this._samplesPerBeat - this._sampleCounter;
        if (remaining > blockSize) {
            // No beat in this block — just advance the counter.
            this._sampleCounter += blockSize;
            return;
        }

        // At least one beat falls within this block.
        this._fireBeat();
        this._currentBeat = (this._currentBeat + 1) % this._config.beatsPerBar;
        this._sampleCounter = blockSize - remaining;

        // Handle multiple beats in one block (very fast tempo or large block).
        while (this._sampleCounter >= this._samplesPerBeat) {
            this._fireBeat();
            this._currentBeat = (this._currentBeat + 1) % this._config.beatsPerBar;
            this._sampleCounter -= this._samplesPerBeat;
        }
    }

    /**
     * Fires a click for the current `_currentBeat` and notifies the
     * count-in controller.
     */
    private _fireBeat(): void {
        const accent = this._config.accentPattern[this._currentBeat];
        this._triggerClick(accent);
        if (this._countIn !== null) {
            this._countIn.onBeatTriggered();
        }
    }

    /**
     * Maps an accent level to a velocity and invokes `_onBeat` with
     * the single metronome key. Accentuation is conveyed through dynamics
     * (velocity), not different percussion sounds.
     *
     * @param accentLevel Beat accent level from `_config.accentPattern`.
     */
    private _triggerClick(accentLevel: number): void {
        if (this._onBeat === null) {
            return;
        }
        let velocity: number;
        if (accentLevel >= 3) {
            velocity = this._config.strongVelocity;
        } else if (accentLevel >= 2) {
            velocity = this._config.mediumVelocity;
        } else {
            velocity = this._config.weakVelocity;
        }
        this._onBeat(this._config.key, velocity);
    }

    /**
     * Computes `_samplesPerBeat` from the stored tempo, beat unit, and sample rate.
     *
     * Formula (SF2 §8.1 / MIDI spec):
     *   secondsPerQuarter = tempo / 1_000_000
     *   secondsPerBeat    = secondsPerQuarter × (4 / beatUnit)
     *   samplesPerBeat    = round(secondsPerBeat × sampleRate)
     *
     * Example: 500 000 µs, beatUnit=4, 44100 Hz → 0.5 × 1.0 × 44100 = 22 050.
     */
    private _recomputeSamplesPerBeat(): void {
        if (this._config.beatUnit <= 0) {
            return;
        }
        const secondsPerQuarter = this._tempo / 1_000_000.0;
        const secondsPerBeat = secondsPerQuarter * (4.0 / this._config.beatUnit);
        this._samplesPerBeat = Math.round(secondsPerBeat * this._sampleRate);
    }
}
