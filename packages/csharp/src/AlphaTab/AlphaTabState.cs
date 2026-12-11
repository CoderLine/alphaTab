using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Windows.Input;
using AlphaTab.Synth;

namespace AlphaTab;

/// <summary>
/// The observable state of an engine, for data binding: the loaded score, the player state and
/// position, the readiness for playback and the latest error, plus commands for player buttons.
/// </summary>
/// <remarks>
/// Every engine created for a control has one state, which is disposed with the engine. The properties
/// reflect the events of the engine; <see cref="PropertyChanged"/> and the
/// <see cref="ICommand.CanExecuteChanged"/> events are raised on the UI thread. Everything not covered
/// here is available on the engine itself.
/// </remarks>
/// <since>1.10.0</since>
public sealed class AlphaTabState : INotifyPropertyChanged, IDisposable
{
    private readonly IEngine _engine;
    private readonly List<Action> _subscriptions = new();
    private readonly PlayerCommand[] _commands;

    private Model.Score? _score;
    private PlayerState _playerState;
    private bool _isReadyForPlayback;
    private PositionChangedEventArgs? _position;
    private Exception? _error;

    private AlphaTabState(IEngine engine)
    {
        _engine = engine;
        _score = engine.Score;
        _playerState = engine.PlayerState;
        _isReadyForPlayback = engine.IsReadyForPlayback;
        var play = new PlayerCommand(this, Play);
        var pause = new PlayerCommand(this, Pause);
        var playPause = new PlayerCommand(this, PlayPause);
        var stop = new PlayerCommand(this, Stop);
        PlayCommand = play;
        PauseCommand = pause;
        PlayPauseCommand = playPause;
        StopCommand = stop;
        _commands = new[] { play, pause, playPause, stop };
    }

    /// <summary>
    /// Creates the state of <paramref name="api"/> while its facade initializes, on the UI thread: the state
    /// subscribes to the events of the engine before anyone else can.
    /// </summary>
    internal static AlphaTabState Create<TSettings>(AlphaTabApiBase<TSettings> api)
    {
        var state = new AlphaTabState(new Engine<TSettings>(api));
        state._subscriptions.Add(api.ScoreLoaded.On(score =>
        {
            state.Score = score;
            state.Error = null;
        }));
        state._subscriptions.Add(api.PlayerStateChanged.On(e => state.PlayerState = e.State));
        state._subscriptions.Add(api.PlayerPositionChanged.On(e => state.Position = e));
        state._subscriptions.Add(api.Error.On(e => state.Error = e));
        state._subscriptions.Add(api.MidiLoad.On(_ => state.UpdateReadyForPlayback()));
        state._subscriptions.Add(api.MidiLoaded.On(_ => state.UpdateReadyForPlayback()));
        state._subscriptions.Add(api.SoundFontLoaded.On(state.UpdateReadyForPlayback));
        state._subscriptions.Add(api.PlayerReady.On(state.UpdateReadyForPlayback));
        return state;
    }

    /// <inheritdoc />
    public event PropertyChangedEventHandler? PropertyChanged;

    /// <summary>The loaded score, <c>null</c> before the first load.</summary>
    public Model.Score? Score
    {
        get => _score;
        private set => Set(ref _score, value, nameof(Score));
    }

    /// <summary>Whether the player plays or is paused.</summary>
    public PlayerState PlayerState
    {
        get => _playerState;
        private set => Set(ref _playerState, value, nameof(PlayerState));
    }

    /// <summary>
    /// Whether the sound font and the song are loaded, so <see cref="Play"/> starts playback. The player
    /// commands can execute while it is true.
    /// </summary>
    public bool IsReadyForPlayback
    {
        get => _isReadyForPlayback;
        private set
        {
            if (Set(ref _isReadyForPlayback, value, nameof(IsReadyForPlayback)))
            {
                foreach (var command in _commands)
                {
                    command.RaiseCanExecuteChanged();
                }
            }
        }
    }

    /// <summary>
    /// The latest playback position, <c>null</c> before the player reported one. It changes many times
    /// per second while playing.
    /// </summary>
    public PositionChangedEventArgs? Position
    {
        get => _position;
        private set => Set(ref _position, value, nameof(Position));
    }

    /// <summary>The latest error of loading, rendering or playback; <c>null</c> again after a score loads.</summary>
    public Exception? Error
    {
        get => _error;
        private set => Set(ref _error, value, nameof(Error));
    }

    /// <summary><see cref="Play"/> as a command.</summary>
    public ICommand PlayCommand { get; }

    /// <summary><see cref="Pause"/> as a command.</summary>
    public ICommand PauseCommand { get; }

    /// <summary><see cref="PlayPause"/> as a command.</summary>
    public ICommand PlayPauseCommand { get; }

    /// <summary><see cref="Stop"/> as a command.</summary>
    public ICommand StopCommand { get; }

    /// <summary>Starts playback, if <see cref="IsReadyForPlayback"/>.</summary>
    public void Play()
    {
        _engine.Play();
    }

    /// <summary>Pauses playback.</summary>
    public void Pause()
    {
        _engine.Pause();
    }

    /// <summary>Starts or pauses playback.</summary>
    public void PlayPause()
    {
        _engine.PlayPause();
    }

    /// <summary>Stops playback and moves to the start of the song or the playback range.</summary>
    public void Stop()
    {
        _engine.Stop();
    }

    /// <summary>
    /// Changes the settings and applies them: runs <paramref name="change"/> on the settings of the
    /// engine, then updates the engine and renders the score again, once.
    /// </summary>
    public void UpdateSettings(Action<Settings> change)
    {
        _engine.UpdateSettings(change);
    }

    /// <summary>Stops following the events of the engine.</summary>
    public void Dispose()
    {
        foreach (var unsubscribe in _subscriptions)
        {
            unsubscribe();
        }

        _subscriptions.Clear();
    }

    private void UpdateReadyForPlayback()
    {
        IsReadyForPlayback = _engine.IsReadyForPlayback;
    }

    private bool Set<T>(ref T field, T value, string propertyName)
    {
        if (EqualityComparer<T>.Default.Equals(field, value))
        {
            return false;
        }

        field = value;
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(propertyName));
        return true;
    }

    private interface IEngine
    {
        Model.Score? Score { get; }
        PlayerState PlayerState { get; }
        bool IsReadyForPlayback { get; }
        void Play();
        void Pause();
        void PlayPause();
        void Stop();
        void UpdateSettings(Action<Settings> change);
    }

    private sealed class Engine<TSettings> : IEngine
    {
        private readonly AlphaTabApiBase<TSettings> _api;

        public Engine(AlphaTabApiBase<TSettings> api)
        {
            _api = api;
        }

        public Model.Score? Score => _api.Score;
        public PlayerState PlayerState => _api.PlayerState;
        public bool IsReadyForPlayback => _api.IsReadyForPlayback;

        public void Play()
        {
            _api.Play();
        }

        public void Pause()
        {
            _api.Pause();
        }

        public void PlayPause()
        {
            _api.PlayPause();
        }

        public void Stop()
        {
            _api.Stop();
        }

        public void UpdateSettings(Action<Settings> change)
        {
            _api.UpdateSettings(change);
        }
    }

    private sealed class PlayerCommand : ICommand
    {
        private readonly AlphaTabState _state;
        private readonly Action _execute;

        public PlayerCommand(AlphaTabState state, Action execute)
        {
            _state = state;
            _execute = execute;
        }

        public event EventHandler? CanExecuteChanged;

        public bool CanExecute(object? parameter)
        {
            return _state.IsReadyForPlayback;
        }

        public void Execute(object? parameter)
        {
            _execute();
        }

        public void RaiseCanExecuteChanged()
        {
            CanExecuteChanged?.Invoke(this, EventArgs.Empty);
        }
    }
}
