package alphaTab.platform.android

import alphaTab.synth.PlayerState
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import androidx.core.content.ContextCompat

/**
 * Holds the audio focus while the player plays: requests it when playback starts and abandons it
 * when playback pauses or stops. Pauses the player when the focus is lost and when the audio
 * output becomes noisy (headphones unplugged); after a transient loss, regaining the focus resumes
 * playback.
 */
internal class AudioFocusHandler(
    private val context: Context,
    private val pause: () -> Unit,
    private val play: () -> Unit
) {
    private val _audioManager: AudioManager? =
        context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

    private var _request: AudioFocusRequest? = null
    private var _isPlaying = false
    private var _resumeOnGain = false
    private var _noisyRegistered = false

    var isEnabled: Boolean = true
        set(value) {
            field = value
            if (!value) {
                release()
            } else if (_isPlaying) {
                acquire()
            }
        }

    private val _focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_LOSS -> {
                _resumeOnGain = false
                pause()
            }

            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                if (_isPlaying) {
                    _resumeOnGain = true
                    pause()
                }
            }

            AudioManager.AUDIOFOCUS_GAIN -> {
                if (_resumeOnGain) {
                    _resumeOnGain = false
                    play()
                }
            }
        }
    }

    private val _noisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                pause()
            }
        }
    }

    fun onPlayerStateChanged(state: PlayerState) {
        _isPlaying = state == PlayerState.Playing
        if (_isPlaying) {
            _resumeOnGain = false
            if (isEnabled) {
                acquire()
            }
        } else if (!_resumeOnGain) {
            release()
        }
    }

    private fun acquire() {
        val audioManager = _audioManager ?: return
        if (_request == null) {
            val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                .setOnAudioFocusChangeListener(_focusListener)
                .build()
            if (audioManager.requestAudioFocus(request) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                pause()
                return
            }
            _request = request
        }
        if (!_noisyRegistered) {
            ContextCompat.registerReceiver(
                context,
                _noisyReceiver,
                IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            _noisyRegistered = true
        }
    }

    fun release() {
        _resumeOnGain = false
        val request = _request
        if (request != null) {
            _request = null
            _audioManager?.abandonAudioFocusRequest(request)
        }
        if (_noisyRegistered) {
            _noisyRegistered = false
            context.unregisterReceiver(_noisyReceiver)
        }
    }
}
