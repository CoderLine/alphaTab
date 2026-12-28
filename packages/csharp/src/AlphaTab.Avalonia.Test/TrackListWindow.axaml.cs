using System.ComponentModel;
using Avalonia.Controls;
using Avalonia.Markup.Xaml;
using AlphaTab.Model;

namespace AlphaTab.Avalonia.Test;

public partial class TrackListWindow : Window
{
    public TrackListWindow()
    {
        AvaloniaXamlLoader.Load(this);
    }

    public ListBox Tracks => this.FindControl<ListBox>("List")!;
}

/// <summary>
/// A view model selecting the first track of every song, as the samples do: it subscribes to the engine
/// before the view binds the state.
/// </summary>
public sealed class TrackListViewModel : INotifyPropertyChanged
{
    private Track? _selectedTrack;

    public TrackListViewModel(AlphaTabApi engine)
    {
        Engine = engine;
        engine.ScoreLoaded.On(score => SelectedTrack = score.Tracks[0]);
    }

    public AlphaTabApi Engine { get; }

    public Track? SelectedTrack
    {
        get => _selectedTrack;
        set
        {
            if (_selectedTrack == value)
            {
                return;
            }

            _selectedTrack = value;
            PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(SelectedTrack)));
        }
    }

    public event PropertyChangedEventHandler? PropertyChanged;
}
