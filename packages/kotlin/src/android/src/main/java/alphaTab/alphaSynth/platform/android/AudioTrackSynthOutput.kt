package alphaTab.alphaSynth.platform.android

import alphaTab.alphaSynth.platform.SpscAudioSink
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioTimestamp
import android.media.AudioTrack
import android.os.Process
import kotlin.math.max
import kotlin.math.min

/**
 * Android device output: a streaming float [AudioTrack] fed by a write loop that pulls from a
 * [SpscAudioSink].
 *
 * The loop thread (audio priority) reads one quantum from the sink and hands it to
 * `AudioTrack.write(..., WRITE_BLOCKING)`, which paces the loop at the device rate. Keep the
 * track playing for the lifetime of the player: pause, stop and seek are realised by the sink
 * (fade, epoch), and position reports only advance while the loop pulls. After every write the
 * loop sets the frames pulled from the sink but not yet presented by the device as the sink's
 * [SpscAudioSink.outputLatencyFrames] (from `AudioTrack.getTimestamp`; until the track reports one,
 * its buffer plus one quantum), so reported positions follow the audible audio.
 *
 * @param sink Ring of the synthesis worker.
 * @param sampleRate Sample rate the worker renders at; the track is opened with it.
 * @param quantumFrames Frames per write.
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
internal class AudioTrackSynthOutput(
    private val sink: SpscAudioSink,
    sampleRate: Int,
    private val quantumFrames: Int = 512
) : AutoCloseable {
    private val _buffer = FloatArray(quantumFrames * 2)
    private val _sampleRate = sampleRate
    private val _timestamp = AudioTimestamp()
    private val _track: AudioTrack
    private var _thread: Thread? = null

    @Volatile
    private var _stopped = false

    init {
        val format = AudioFormat.Builder()
            .setSampleRate(sampleRate)
            .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
            .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
            .build()
        val minBytes = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_STEREO,
            AudioFormat.ENCODING_PCM_FLOAT
        )
        _track = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            )
            .setAudioFormat(format)
            .setBufferSizeInBytes(max(minBytes, quantumFrames * 2 * 4))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
    }

    /** Routes the track to [device], or to the default output for `null`. */
    public fun setOutputDevice(device: AudioDeviceInfo?) {
        _track.preferredDevice = device
    }

    /** Starts the track and the write loop. */
    public fun start() {
        if (_thread != null) {
            return
        }
        _stopped = false
        _track.play()
        val thread = Thread({ writeLoop() }, "alphaSynth AudioTrack output")
        _thread = thread
        thread.start()
    }

    /** Stops the write loop and releases the track. */
    override fun close() {
        _stopped = true
        _track.pause()
        _track.flush()
        _thread?.join()
        _thread = null
        _track.stop()
        _track.release()
    }

    private fun writeLoop() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
        val floats = quantumFrames * 2
        var framesRead = 0L
        while (!_stopped) {
            sink.read(_buffer, 0, quantumFrames)
            framesRead += quantumFrames
            var offset = 0
            while (offset < floats && !_stopped) {
                val written = _track.write(_buffer, offset, floats - offset, AudioTrack.WRITE_BLOCKING)
                if (written < 0) {
                    // Track error (e.g. device gone): back off instead of draining the sink.
                    Thread.sleep(10)
                    break
                }
                if (written == 0) {
                    break
                }
                offset += written
            }
            sink.outputLatencyFrames = if (_track.getTimestamp(_timestamp)) {
                AudioTrackLatency.pendingFrames(
                    framesRead,
                    _timestamp.framePosition,
                    _timestamp.nanoTime,
                    System.nanoTime(),
                    _sampleRate
                )
            } else {
                _track.bufferSizeInFrames + quantumFrames
            }
        }
    }
}

/** The latency arithmetic of [AudioTrackSynthOutput]. */
internal object AudioTrackLatency {
    /**
     * Frames pulled from the sink that the device has not presented at [nowNanos]: [framesRead]
     * minus the presented frames extrapolated from a timestamp ([presentedFrames] at
     * [presentedNanos], both from `AudioTrack.getTimestamp`) at [sampleRate]; at least 0.
     */
    public fun pendingFrames(
        framesRead: Long,
        presentedFrames: Long,
        presentedNanos: Long,
        nowNanos: Long,
        sampleRate: Int
    ): Int {
        val presented = presentedFrames + (nowNanos - presentedNanos) * sampleRate / 1_000_000_000L
        return max(0L, min(framesRead - presented, Int.MAX_VALUE.toLong())).toInt()
    }
}
