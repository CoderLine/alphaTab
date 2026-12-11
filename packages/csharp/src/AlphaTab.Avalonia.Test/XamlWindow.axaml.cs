using Avalonia.Controls;
using Avalonia.Markup.Xaml;

namespace AlphaTab.Avalonia.Test;

public partial class XamlWindow : Window
{
    public XamlWindow()
    {
        AvaloniaXamlLoader.Load(this);
    }

    public AlphaTabView AlphaTab => this.FindControl<AlphaTabView>("View")!;
}

/// <summary>A view model keeping the engine, as an app would.</summary>
public sealed class XamlViewModel
{
    public XamlViewModel(AlphaTabApi engine)
    {
        Engine = engine;
    }

    public AlphaTabApi Engine { get; }
}
