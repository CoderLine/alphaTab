using Microsoft.Maui.Controls;
using Microsoft.Maui.Controls.Hosting;
using Microsoft.Maui.Hosting;

namespace AlphaTab.Maui.DeviceTests;

public static class MauiProgram
{
    public static MauiApp CreateMauiApp()
    {
        var builder = MauiApp.CreateBuilder();
        builder.UseMauiApp<App>().UseAlphaTab();
        return builder.Build();
    }
}

public sealed class App : Application
{
#if WINDOWS
    protected override void OnStart()
    {
        base.OnStart();
        TestRunner.StartIfRequested();
    }
#endif

    protected override Window CreateWindow(Microsoft.Maui.IActivationState? activationState)
    {
        return new Window(new ContentPage { Content = new Label { Text = "alphaTab MAUI device tests" } });
    }
}
