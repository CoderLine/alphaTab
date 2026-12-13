using System;
using System.ComponentModel;
using System.Windows.Input;

namespace AlphaTab;

/// <remarks>
/// <see cref="PropertyChanged"/> and the <see cref="ICommand.CanExecuteChanged"/> events of the commands are
/// raised on the UI thread, with the property names of this class. The state of the API object of a control is
/// <c>State</c> of the control, or <c>GetState()</c> of the API object.
/// </remarks>
public partial class AlphaTabState : INotifyPropertyChanged
{
    private PropertyChangedEventHandler? _propertyChanged;
    private bool _isObserved;
    private Action _play = () => { };
    private Action _pause = () => { };
    private Action _playPause = () => { };
    private Action _stop = () => { };
    private ICommand? _playCommand;
    private ICommand? _pauseCommand;
    private ICommand? _playPauseCommand;
    private ICommand? _stopCommand;

    /// <inheritdoc />
    public event PropertyChangedEventHandler? PropertyChanged
    {
        add
        {
            Observe();
            _propertyChanged += value;
        }
        remove => _propertyChanged -= value;
    }

    /// <summary>Starts playback (<c>Play()</c> of the API object) as a command, executable while
    /// <see cref="IsReadyForPlayback"/>.</summary>
    public ICommand PlayCommand => _playCommand ??= new PlayerCommand(this, () => _play());

    /// <summary>Pauses playback (<c>Pause()</c> of the API object) as a command, executable while
    /// <see cref="IsReadyForPlayback"/>.</summary>
    public ICommand PauseCommand => _pauseCommand ??= new PlayerCommand(this, () => _pause());

    /// <summary>Starts or pauses playback (<c>PlayPause()</c> of the API object) as a command, executable while
    /// <see cref="IsReadyForPlayback"/>.</summary>
    public ICommand PlayPauseCommand => _playPauseCommand ??= new PlayerCommand(this, () => _playPause());

    /// <summary>Stops playback (<c>Stop()</c> of the API object) as a command, executable while
    /// <see cref="IsReadyForPlayback"/>.</summary>
    public ICommand StopCommand => _stopCommand ??= new PlayerCommand(this, () => _stop());

    /// <summary>Lets the commands control the player of <paramref name="api"/>.</summary>
    internal void BindPlayer<TSettings>(AlphaTabApiBase<TSettings> api)
    {
        _play = () => api.Play();
        _pause = api.Pause;
        _playPause = api.PlayPause;
        _stop = api.Stop;
    }

    private void Observe()
    {
        if (_isObserved)
        {
            return;
        }

        _isObserved = true;
        Changed.On(property =>
        {
            _propertyChanged?.Invoke(this, new PropertyChangedEventArgs(property.ToString()));
            if (property == AlphaTabStateProperty.IsReadyForPlayback)
            {
                PlayerCommand.RaiseCanExecuteChanged(_playCommand);
                PlayerCommand.RaiseCanExecuteChanged(_pauseCommand);
                PlayerCommand.RaiseCanExecuteChanged(_playPauseCommand);
                PlayerCommand.RaiseCanExecuteChanged(_stopCommand);
            }
        });
    }

    private sealed class PlayerCommand : ICommand
    {
        private readonly AlphaTabState _state;
        private readonly Action _execute;
        private EventHandler? _canExecuteChanged;

        public PlayerCommand(AlphaTabState state, Action execute)
        {
            _state = state;
            _execute = execute;
        }

        public event EventHandler? CanExecuteChanged
        {
            add
            {
                _state.Observe();
                _canExecuteChanged += value;
            }
            remove => _canExecuteChanged -= value;
        }

        public bool CanExecute(object? parameter)
        {
            return _state.IsReadyForPlayback;
        }

        public void Execute(object? parameter)
        {
            _execute();
        }

        public static void RaiseCanExecuteChanged(ICommand? command)
        {
            if (command is PlayerCommand c)
            {
                c._canExecuteChanged?.Invoke(c, EventArgs.Empty);
            }
        }
    }
}
