import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { VoiceRenderBuffers } from '@coderline/alphasynth/core/synthesis/VoiceRenderBuffers';

/**
 * Fixed-capacity pool of pre-allocated `Voice` objects with O(1) alloc/free via
 * an integer free-stack.
 *
 * Voices are pre-allocated at construction time so that `noteOn` paths perform
 * zero heap allocations. When all _voices are in use, `grow` attempts to add a
 * batch of new _voices up to `SynthConstants.VoicePoolHardMax`. If the pool
 * is truly exhausted, `acquireVoice` kills the oldest active voice and reuses
 * its slot.
 *
 * The `forEachActive` method is the render-hot-path iterator; it scans the
 * voice array linearly and invokes the callback for every voice where
 * `isActive` is true.
 *
 * @internal
 */
export class VoicePool {
    private readonly _voices: Array<Voice>;
    /** Stack of free voice indices; top is at `_freeCount - 1`. */
    private readonly _freeStack: Int32Array;
    /** Number of entries currently in `_freeStack`. */
    private _freeCount: number;
    /** Maps each `Voice` instance to its index in `_voices` for O(1) `release`. */
    private readonly _voiceIndexMap: Map<Voice, number>;
    /**
     * Compact list of currently active _voices; kept contiguous via swap-remove.
     * `forEachActive` iterates this list instead of the full sparse `_voices` array,
     * so it visits exactly N_active entries rather than N_allocated.
     */
    private readonly _activeList: Array<Voice>;
    /** Number of valid entries in `_activeList`. */
    private _activeListCount: number;
    /** Stage buffers shared by all voices; voices render sequentially. */
    private readonly _renderBuffers: VoiceRenderBuffers = new VoiceRenderBuffers();

    /**
     * @param initialSize Number of _voices to pre-allocate. Clamped to [1, VoicePoolHardMax].
     */
    constructor(initialSize: number) {
        const size = Math.min(Math.max(initialSize, 1), SynthConstants.VoicePoolHardMax);
        this._voices = new Array<Voice>(size);
        this._freeStack = new Int32Array(SynthConstants.VoicePoolHardMax);
        this._freeCount = 0;
        this._voiceIndexMap = new Map<Voice, number>();
        this._activeList = new Array<Voice>(SynthConstants.VoicePoolHardMax);
        this._activeListCount = 0;

        for (let i = 0; i < size; i++) {
            const v = new Voice(this._renderBuffers);
            this._voices[i] = v;
            this._voiceIndexMap.set(v, i);
            this._freeStack[this._freeCount++] = i;
        }
    }

    /**
     * Returns a `Voice` ready for `noteOn`, growing the pool or stealing if needed.
     *
     * Tries the free stack first; if empty calls `grow`. If still empty (at
     * `VoicePoolHardMax` with all _voices active), kills the first active voice
     * and reuses its slot. Always returns a valid, inactive `Voice`.
     */
    acquireVoice(): Voice {
        if (this._freeCount === 0) {
            this.grow();
        }
        if (this._freeCount === 0) {
            // At hard maximum; steal the lowest-priority active voice.
            // Prefer releasing _voices (stealScore in [0,1]) over sustaining/attacking
            // ones (stealScore in [1,2]); within each group, steal the quietest.
            let bestActiveIdx = -1;
            let bestScore = Number.MAX_VALUE;
            for (let i = 0; i < this._activeListCount; i++) {
                const score = this._activeList[i].stealScore;
                if (score < bestScore) {
                    bestScore = score;
                    bestActiveIdx = i;
                }
            }
            if (bestActiveIdx >= 0) {
                const stolen = this._activeList[bestActiveIdx];
                stolen.kill();
                const voiceIdx = this._voiceIndexMap.get(stolen);
                if (voiceIdx !== undefined) {
                    this._freeStack[this._freeCount++] = voiceIdx;
                }
            }
        }
        const index = this._freeStack[--this._freeCount];
        const voice = this._voices[index];
        // Add to compact active list only if not already present (stealing reuses the
        // same Voice object that is still in the list with activeListSlot >= 0).
        if (voice.activeListSlot < 0) {
            voice.activeListSlot = this._activeListCount;
            this._activeList[this._activeListCount++] = voice;
        }
        return voice;
    }

    /**
     * Returns a voice to the free stack. Sets `isActive = false` as a safety
     * measure; the voice must not be used after this call until re-acquired.
     *
     * @param voice A voice previously returned by `acquireVoice`.
     */
    /**
     * Active voice at `index` in the compact active list, `0 ≤ index < activeCount`.
     * Iterating from `activeCount − 1` down to 0 visits every voice once even when the
     * loop body calls `release` (same contract as `forEachActive`), without a callback
     * closure; the event paths use this so that MIDI events do not allocate.
     */
    activeVoiceAt(index: number): Voice {
        return this._activeList[index];
    }

    release(voice: Voice): void {
        voice.isActive = false;

        // Swap-remove from the compact active list in O(1).
        const slot = voice.activeListSlot;
        if (slot >= 0) {
            const last = this._activeList[--this._activeListCount];
            this._activeList[slot] = last;
            last.activeListSlot = slot;
            voice.activeListSlot = -1;
        }

        const idx = this._voiceIndexMap.get(voice);
        if (idx !== undefined) {
            this._freeStack[this._freeCount++] = idx;
        }
    }

    /**
     * Calls `callback` for every voice where `isActive` is `true`.
     * Iterates the compact active list (N_active entries) rather than the full
     * sparse pool. Safe to call `pool.release(voice)` or `voice.kill()` inside
     * the callback — swap-remove and the isActive guard ensure no voice is
     * visited twice or missed.
     *
     * @param callback Invoked with each active voice; must not allocate.
     */
    forEachActive(callback: (voice: Voice) => void): void {
        // Iterate backwards so that pool.release() inside the callback is safe:
        // the element swapped into slot i was already visited (higher index),
        // and i-- skips it without missing any unvisited voice.
        // The isActive guard handles _voices that are killed (voice.kill()) without
        // a pool.release() call — they stay in the list but are skipped here.
        for (let i = this._activeListCount - 1; i >= 0; i--) {
            if (this._activeList[i].isActive) {
                callback(this._activeList[i]);
            }
        }
    }

    /**
     * Attempts to add `VoicePoolGrowthBatch` new _voices to the pool, up to
     * `VoicePoolHardMax`.
     *
     * @returns `true` if at least one new voice was added; `false` if the pool
     *   is already at the hard maximum.
     */
    grow(): boolean {
        const currentSize = this._voices.length;
        if (currentSize >= SynthConstants.VoicePoolHardMax) {
            return false;
        }

        const batchSize = Math.min(SynthConstants.VoicePoolGrowthBatch, SynthConstants.VoicePoolHardMax - currentSize);

        for (let i = 0; i < batchSize; i++) {
            const v = new Voice(this._renderBuffers);
            const index = this._voices.length;
            this._voices.push(v);
            this._voiceIndexMap.set(v, index);
            this._freeStack[this._freeCount++] = index;
        }
        return true;
    }

    /** Total number of _voices in the pool (free + active). */
    get totalCount(): number {
        return this._voices.length;
    }

    /** Number of _voices currently available for allocation. */
    get freeVoiceCount(): number {
        return this._freeCount;
    }

    /** Number of _voices currently sounding. */
    get activeCount(): number {
        return this._activeListCount;
    }
}
