using Android.App;
using Android.Content.PM;
using Microsoft.Maui;

namespace AlphaTab.Maui.DeviceTests;

/// <summary>The activity of the MAUI template: it handles configuration changes itself.</summary>
[Activity(Theme = "@style/Maui.MainTheme.NoActionBar", MainLauncher = true,
    ConfigurationChanges = ConfigChanges.ScreenSize | ConfigChanges.Orientation | ConfigChanges.UiMode |
                           ConfigChanges.ScreenLayout | ConfigChanges.SmallestScreenSize | ConfigChanges.Density)]
public sealed class MainActivity : MauiAppCompatActivity
{
}
