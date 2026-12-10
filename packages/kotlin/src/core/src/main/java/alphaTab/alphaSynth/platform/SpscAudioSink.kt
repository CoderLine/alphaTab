package alphaTab.alphaSynth.platform

import alphaTab.alphaSynth.player.ISynthAudioSink
import alphaTab.core.ecmaScript.Float32Array
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/**
 * Native [ISynthAudioSink]: a lock-free single-producer single-consumer ring of interleaved
 * stereo frames between the synthesis thread (producer, `SynthWorkerHandler`) and the audio
 * thread (consumer, [read]).
 *
 * Flush and position semantics match the web `PortAudioConsumer`: a flush starts a new epoch; the
 * consumer fades the audio it was about to play over the requested frames (linear,
 * gain = remaining / total), drops the rest of the old epoch and reports the final frame count of
 * the faded epoch followed by the new epoch. Only frames handed to the device by [read] count as
 * played; underruns output silence and do not advance the count.
 *
 * Device latency: with [outputLatencyFrames] set, a report of the playing epoch is held back until
 * the device has pulled that many further frames (silence included), so the reported count follows
 * what is audible and never decreases within an epoch. The reports of a flush and of a fade are not
 * delayed: a pause or seek resumes after every frame the device was handed.
 *
 * One-shots ([playOneShot]) are mixed into the output after the ring copy, also while the ring is
 * empty. They are never counted as played, belong to no epoch and are not touched by flushes; a
 * new one replaces the sounding one, which fades out. The producer hands a one-shot over through a
 * single pending slot that [read] swaps out.
 *
 * Threading: [writableFrames], [write], [commit], [flush], [playOneShot] and [tryTakeReport] are
 * called on the synthesis thread only, [read] on the audio thread only. Frame counters are volatile; flushes
 * travel as an ordered linked list of immutable requests allocated by the producer; reports travel
 * in a fixed ring. [read] never blocks and never allocates.
 *
 * @param sampleRate Sample rate of the rendered audio.
 * @param bufferTimeMilliseconds Ring size, rounded up to whole 128-frame render blocks.
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
public class SpscAudioSink internal constructor(sampleRate: Double, bufferTimeMilliseconds: Double) : ISynthAudioSink {
    public companion object {
        /** Report slots between the audio thread and the synthesis thread. */
        public const val REPORT_CAPACITY: Int = 256

        /**
         * Reads whose reports can be held back for [outputLatencyFrames]; beyond it the oldest is
         * reported early.
         */
        public const val LATENCY_HISTORY_CAPACITY: Int = 256
    }

    private class FlushRequest(val epoch: Int, val marker: Long, val fadeFrames: Int) {
        @Volatile
        var next: FlushRequest? = null
    }

    private class OneShot(val data: FloatArray, val frames: Int, val fadeFrames: Int)

    // One-shot slot, producer -> audio thread, and the consumer's one-shot state.
    private val _pendingOneShot = AtomicReference<OneShot?>(null)
    private var _oneShot: OneShot? = null
    private var _oneShotPos = 0
    private var _oneShotFadeOut: OneShot? = null
    private var _fadeOutPos = 0
    private var _fadeOutRemaining = 0
    private var _fadeOutTotal = 0

    /** Ring size in stereo frames (the target buffer fill). */
    public val capacityFrames: Int

    private val _ring: FloatArray
    private val _fadeBuffer: FloatArray

    // Producer state; _written is the absolute frame count written.
    @Volatile
    private var _written: Long = 0
    private var _producerEpoch: Int = 0
    private var _flushTail: FlushRequest

    // Consumer state; _read is the absolute frame count consumed or dropped.
    @Volatile
    private var _read: Long = 0
    private var _flushSeen: FlushRequest

    @Volatile
    private var _epoch: Int = 0
    private var _played: Long = 0
    private var _fading = false
    private var _fadeLength = 0
    private var _fadePos = 0
    private var _fadeRemaining = 0
    private var _fadeTotal = 0.0
    private var _fadeEpoch = 0
    private var _fadePlayed: Long = 0
    private var _lastReportEpoch = -1
    private var _lastReportPlayed: Long = -1

    // Device clock (frames pulled by read, silence included) and the reports held back for the
    // device latency: the played count of the current epoch after each read.
    private var _deviceFrames: Long = 0
    private val _historyDeviceFrames = LongArray(LATENCY_HISTORY_CAPACITY)
    private val _historyPlayed = LongArray(LATENCY_HISTORY_CAPACITY)
    private var _historyHead: Long = 0
    private var _historyTail: Long = 0

    // Reports, audio thread -> synthesis thread.
    private val _reportEpochs = IntArray(REPORT_CAPACITY)
    private val _reportPlayed = LongArray(REPORT_CAPACITY)

    @Volatile
    private var _reportHead: Long = 0

    @Volatile
    private var _reportTail: Long = 0

    private val _underrunFrames = AtomicLong(0)
    private val _framesPlayedTotal = AtomicLong(0)
    private val _droppedReports = AtomicLong(0)
    private val _overflowFrames = AtomicLong(0)

    init {
        val frames = ceil(sampleRate * bufferTimeMilliseconds / 1000.0).toInt()
        capacityFrames = max(1, (frames + 127) / 128) * 128
        _ring = FloatArray(capacityFrames * 2)
        _fadeBuffer = FloatArray(capacityFrames * 2)
        _flushTail = FlushRequest(0, 0, 0)
        _flushSeen = _flushTail
    }

    /**
     * Called on the audio thread at the end of every [read] that consumed audio or completed a
     * flush: new space and reports are available. Must not block.
     */
    @Volatile
    public var dataConsumed: (() -> Unit)? = null

    /**
     * Frames the device plays after [read] handed them over (its buffer and output pipeline);
     * reports of the playing epoch lag by this many pulled frames. Set by the device from any
     * thread; 0 (the default) reports at once.
     */
    @Volatile
    public var outputLatencyFrames: Int = 0
        set(value) {
            field = max(0, value)
        }

    /** Consumer epoch (the last flush the audio thread applied). */
    public val consumerEpoch: Int
        get() = _epoch

    /** Silent frames output inside an epoch after it had started playing. */
    public val underrunFrames: Long
        get() = _underrunFrames.get()

    /** Frames of audio output, all epochs, including fades. */
    public val framesPlayedTotal: Long
        get() = _framesPlayedTotal.get()

    /** Reports dropped because the synthesis thread did not drain them in time. */
    public val droppedReports: Long
        get() = _droppedReports.get()

    /** Frames passed to [write] beyond [writableFrames] and discarded. */
    public val overflowFrames: Long
        get() = _overflowFrames.get()

    // ─── producer (synthesis thread) ─────────────────────────────────

    override val writableFrames: Double
        get() = (capacityFrames - (_written - _read)).toDouble()

    override fun write(samples: Float32Array, frames: Double) {
        var count = frames.toInt()
        val writable = writableFrames.toInt()
        if (count > writable) {
            _overflowFrames.addAndGet((count - writable).toLong())
            count = writable
        }
        if (count <= 0) {
            return
        }
        val source = samples.data
        val written = _written
        val pos = (written % capacityFrames).toInt()
        val first = min(count, capacityFrames - pos)
        System.arraycopy(source, 0, _ring, pos * 2, first * 2)
        if (count > first) {
            System.arraycopy(source, first * 2, _ring, 0, (count - first) * 2)
        }
        _written = written + count
    }

    /** No-op: every written frame is visible to the consumer once [write] returns. */
    override fun commit() {
    }

    override fun flush(fadeFrames: Double): Double {
        _producerEpoch++
        val request = FlushRequest(_producerEpoch, _written, max(0, fadeFrames.toInt()))
        _flushTail.next = request
        _flushTail = request
        return _producerEpoch.toDouble()
    }

    override fun playOneShot(samples: Float32Array, frames: Double, fadeFrames: Double) {
        _pendingOneShot.set(OneShot(samples.data, frames.toInt(), max(0, fadeFrames.toInt())))
    }

    /**
     * Takes the oldest pending consumer report (synthesis thread) into [out] as
     * `[epoch, played]`. Reports arrive in the order the consumer produced them; the final count
     * of a faded epoch precedes the first report of the next.
     */
    public fun tryTakeReport(out: LongArray): Boolean {
        val head = _reportHead
        if (head == _reportTail) {
            return false
        }
        val slot = (head % REPORT_CAPACITY).toInt()
        out[0] = _reportEpochs[slot].toLong()
        out[1] = _reportPlayed[slot]
        _reportHead = head + 1
        return true
    }

    // ─── consumer (audio thread) ─────────────────────────────────────

    /**
     * Fills [frames] interleaved stereo frames of [buffer] from [offset] (in floats) with queued
     * audio, silence where none is queued. Call from the audio thread only.
     */
    public fun read(buffer: FloatArray, offset: Int, frames: Int) {
        // _written is read before the flush list: frames beyond a flush marker are only
        // published after the flush request, so a request missed here also hides its data.
        val written = _written
        var signal = false
        while (true) {
            val next = _flushSeen.next ?: break
            applyFlush(next)
            _flushSeen = next
            signal = true
        }

        var i = 0
        var read = _read
        while (i < frames) {
            if (_fading) {
                i = renderFade(buffer, offset, i, frames)
                signal = true
                continue
            }
            val available = written - read
            if (available <= 0) {
                buffer.fill(0f, offset + i * 2, offset + frames * 2)
                if (_played > 0) {
                    _underrunFrames.addAndGet((frames - i).toLong())
                }
                break
            }
            val n = min((frames - i).toLong(), available).toInt()
            val pos = (read % capacityFrames).toInt()
            val first = min(n, capacityFrames - pos)
            System.arraycopy(_ring, pos * 2, buffer, offset + i * 2, first * 2)
            if (n > first) {
                System.arraycopy(_ring, 0, buffer, offset + (i + first) * 2, (n - first) * 2)
            }
            read += n
            i += n
            _played += n
            _framesPlayedTotal.addAndGet(n.toLong())
            signal = true
        }

        _read = read
        mixOneShot(buffer, offset, frames)
        _deviceFrames += frames
        val latency = outputLatencyFrames
        if (_fading) {
            pushReport(_fadeEpoch, _fadePlayed, false)
        } else if (latency == 0 && _historyHead == _historyTail) {
            pushReport(_epoch, _played, false)
        } else if (reportAudible(latency)) {
            signal = true
        }
        if (signal) {
            dataConsumed?.invoke()
        }
    }

    private fun mixOneShot(buffer: FloatArray, offset: Int, frames: Int) {
        val pending = _pendingOneShot.getAndSet(null)
        if (pending != null) {
            val current = _oneShot
            val left = if (current != null) current.frames - _oneShotPos else 0
            if (current != null && left > 0 && pending.fadeFrames > 0) {
                _oneShotFadeOut = current
                _fadeOutPos = _oneShotPos
                _fadeOutRemaining = min(left, pending.fadeFrames)
                _fadeOutTotal = pending.fadeFrames
            } else {
                _oneShotFadeOut = null
            }
            _oneShot = if (pending.frames > 0) pending else null
            _oneShotPos = 0
        }

        val fading = _oneShotFadeOut
        if (fading != null) {
            val n = min(frames, _fadeOutRemaining)
            var src = _fadeOutPos * 2
            var dst = offset
            var remaining = _fadeOutRemaining
            for (k in 0 until n) {
                remaining--
                val gain = remaining.toFloat() / _fadeOutTotal
                buffer[dst++] += fading.data[src++] * gain
                buffer[dst++] += fading.data[src++] * gain
            }
            _fadeOutPos += n
            _fadeOutRemaining = remaining
            if (remaining <= 0) {
                _oneShotFadeOut = null
            }
        }

        val oneShot = _oneShot
        if (oneShot != null) {
            val n = min(frames, oneShot.frames - _oneShotPos)
            var src = _oneShotPos * 2
            var dst = offset
            for (k in 0 until n * 2) {
                buffer[dst++] += oneShot.data[src++]
            }
            _oneShotPos += n
            if (_oneShotPos >= oneShot.frames) {
                _oneShot = null
            }
        }
    }

    private fun applyFlush(request: FlushRequest) {
        val read = _read
        if (!_fading) {
            _fadeEpoch = _epoch
            _fadePlayed = _played
            val fade = max(0L, min(request.marker - read, request.fadeFrames.toLong())).toInt()
            for (f in 0 until fade) {
                val pos = ((read + f) % capacityFrames).toInt() * 2
                _fadeBuffer[f * 2] = _ring[pos]
                _fadeBuffer[f * 2 + 1] = _ring[pos + 1]
            }
            _fadeLength = fade
            _fadePos = 0
            if (fade > 0) {
                _fading = true
                _fadeRemaining = fade
                _fadeTotal = fade.toDouble()
            }
        } else if (request.fadeFrames < _fadeRemaining) {
            // A flush during a fade keeps fading the older audio, at most fadeFrames longer.
            val gain = _fadeRemaining / _fadeTotal
            _fadeRemaining = request.fadeFrames
            _fadeTotal = if (gain > 0) request.fadeFrames / gain else 1.0
        }
        if (request.marker > read) {
            _read = request.marker
        }
        _epoch = request.epoch
        _played = 0
        _historyHead = _historyTail
        if (!_fading) {
            postFlushed()
        }
    }

    private fun renderFade(buffer: FloatArray, offset: Int, start: Int, frames: Int): Int {
        if (_fadeRemaining <= 0 || _fadePos >= _fadeLength) {
            endFade()
            return start
        }
        val n = min(frames - start, min(_fadeLength - _fadePos, _fadeRemaining))
        var remaining = _fadeRemaining
        var src = _fadePos * 2
        var dst = offset + start * 2
        for (k in 0 until n) {
            remaining--
            val gain = (remaining / _fadeTotal).toFloat()
            buffer[dst++] = _fadeBuffer[src++] * gain
            buffer[dst++] = _fadeBuffer[src++] * gain
        }
        _fadePos += n
        _fadeRemaining = remaining
        _fadePlayed += n
        _framesPlayedTotal.addAndGet(n.toLong())
        if (_fadeRemaining <= 0 || _fadePos >= _fadeLength) {
            endFade()
        }
        return start + n
    }

    private fun endFade() {
        _fading = false
        _fadeRemaining = 0
        postFlushed()
    }

    private fun postFlushed() {
        pushReport(_fadeEpoch, _fadePlayed, true)
        pushReport(_epoch, _played, true)
        _fadeEpoch = _epoch
        _fadePlayed = _played
    }

    /**
     * Records the played count of this read and reports the newest recorded count the device has
     * played out (pulled at least [latency] frames ago). Returns whether a report was pushed.
     */
    private fun reportAudible(latency: Int): Boolean {
        var audible = -1L
        if (_historyTail - _historyHead == LATENCY_HISTORY_CAPACITY.toLong()) {
            audible = _historyPlayed[(_historyHead % LATENCY_HISTORY_CAPACITY).toInt()]
            _historyHead++
        }
        val slot = (_historyTail % LATENCY_HISTORY_CAPACITY).toInt()
        _historyDeviceFrames[slot] = _deviceFrames
        _historyPlayed[slot] = _played
        _historyTail++

        while (_historyHead != _historyTail) {
            val head = (_historyHead % LATENCY_HISTORY_CAPACITY).toInt()
            if (_historyDeviceFrames[head] + latency > _deviceFrames) {
                break
            }
            audible = _historyPlayed[head]
            _historyHead++
        }
        if (audible < 0 || (_epoch == _lastReportEpoch && audible <= _lastReportPlayed)) {
            return false
        }
        return pushReport(_epoch, audible, false)
    }

    private fun pushReport(epoch: Int, played: Long, always: Boolean): Boolean {
        if (!always && epoch == _lastReportEpoch && played == _lastReportPlayed) {
            return false
        }
        val tail = _reportTail
        if (tail - _reportHead >= REPORT_CAPACITY) {
            _droppedReports.incrementAndGet()
            return false
        }
        val slot = (tail % REPORT_CAPACITY).toInt()
        _reportEpochs[slot] = epoch
        _reportPlayed[slot] = played
        _reportTail = tail + 1
        _lastReportEpoch = epoch
        _lastReportPlayed = played
        return true
    }
}
