using System;
using Android.Content;
using Android.Media;
using AlphaTab.Synth;
using AndroidX.Core.Content;

namespace AlphaTab.Maui.Platforms.Android;

/// <summary>
/// Holds the audio focus while the player plays: requests it when playback starts and abandons it when
/// playback pauses or stops. Pauses the player when the focus is lost and when the audio output becomes
/// noisy (headphones unplugged); after a transient loss, regaining the focus resumes playback. A denied
/// request only pauses.
/// </summary>
internal sealed class AudioFocusHandler
{
    private readonly Context _context;
    private readonly Action _pause;
    private readonly Action _play;
    private readonly AudioManager? _audioManager;
    private readonly FocusListener _focusListener;
    private readonly NoisyReceiver _noisyReceiver;

    private AudioFocusRequestClass? _request;
    private bool _isPlaying;
    private bool _resumeOnGain;
    private bool _isEnabled = true;

    public AudioFocusHandler(Context context, Action pause, Action play)
    {
        _context = context;
        _pause = pause;
        _play = play;
        _audioManager = context.GetSystemService(Context.AudioService) as AudioManager;
        _focusListener = new FocusListener(this);
        _noisyReceiver = new NoisyReceiver(this);
    }

    /// <summary>Whether the focus is held.</summary>
    internal bool HasFocus => _request != null;

    /// <summary>Whether the becoming-noisy receiver is registered.</summary>
    internal bool IsNoisyReceiverRegistered { get; private set; }

    public bool IsEnabled
    {
        get => _isEnabled;
        set
        {
            _isEnabled = value;
            if (!value)
            {
                Release();
            }
            else if (_isPlaying)
            {
                Acquire();
            }
        }
    }

    public void OnPlayerStateChanged(PlayerState state)
    {
        _isPlaying = state == PlayerState.Playing;
        if (_isPlaying)
        {
            _resumeOnGain = false;
            if (_isEnabled)
            {
                Acquire();
            }
        }
        else if (!_resumeOnGain)
        {
            Release();
        }
    }

    /// <summary>Applies a change of the audio focus, as the focus listener receives it.</summary>
    internal void OnAudioFocusChange(AudioFocus change)
    {
        switch (change)
        {
            case AudioFocus.Loss:
                _resumeOnGain = false;
                _pause();
                break;
            case AudioFocus.LossTransient:
                if (_isPlaying)
                {
                    _resumeOnGain = true;
                    _pause();
                }

                break;
            case AudioFocus.Gain:
                if (_resumeOnGain)
                {
                    _resumeOnGain = false;
                    _play();
                }

                break;
        }
    }

    /// <summary>Handles a broadcast, as the becoming-noisy receiver receives it.</summary>
    internal void OnBroadcast(Intent? intent)
    {
        if (intent?.Action == AudioManager.ActionAudioBecomingNoisy)
        {
            _pause();
        }
    }

    private void Acquire()
    {
        if (_audioManager == null)
        {
            return;
        }

        if (_request == null)
        {
            var request = new AudioFocusRequestClass.Builder(AudioFocus.Gain)
                .SetAudioAttributes(new AudioAttributes.Builder()
                    .SetUsage(AudioUsageKind.Media)!
                    .SetContentType(AudioContentType.Music)!
                    .Build()!)
                .SetOnAudioFocusChangeListener(_focusListener)
                .Build()!;
            if (_audioManager.RequestAudioFocus(request) != AudioFocusRequest.Granted)
            {
                _pause();
                return;
            }

            _request = request;
        }

        if (!IsNoisyReceiverRegistered)
        {
            ContextCompat.RegisterReceiver(_context, _noisyReceiver,
                new IntentFilter(AudioManager.ActionAudioBecomingNoisy), ContextCompat.ReceiverNotExported);
            IsNoisyReceiverRegistered = true;
        }
    }

    public void Release()
    {
        _resumeOnGain = false;
        var request = _request;
        if (request != null)
        {
            _request = null;
            _audioManager?.AbandonAudioFocusRequest(request);
        }

        if (IsNoisyReceiverRegistered)
        {
            IsNoisyReceiverRegistered = false;
            _context.UnregisterReceiver(_noisyReceiver);
        }
    }

    private sealed class FocusListener : Java.Lang.Object, AudioManager.IOnAudioFocusChangeListener
    {
        private readonly AudioFocusHandler _handler;

        public FocusListener(AudioFocusHandler handler)
        {
            _handler = handler;
        }

        public void OnAudioFocusChange(AudioFocus focusChange)
        {
            _handler.OnAudioFocusChange(focusChange);
        }
    }

    private sealed class NoisyReceiver : BroadcastReceiver
    {
        private readonly AudioFocusHandler _handler;

        public NoisyReceiver(AudioFocusHandler handler)
        {
            _handler = handler;
        }

        public override void OnReceive(Context? context, Intent? intent)
        {
            _handler.OnBroadcast(intent);
        }
    }
}
