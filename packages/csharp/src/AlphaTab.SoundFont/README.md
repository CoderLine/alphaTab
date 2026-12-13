# AlphaTab.SoundFont

The default SoundFont of the alphaTab controls for .NET: AlphaTab.Windows (WPF and WinForms), AlphaTab.Avalonia and AlphaTab.Maui depend on this package, so an app referencing one of them plays with the default SoundFont without further setup.

The package holds no assembly. Its build file embeds `soundfont/default.sf3`, the General MIDI subset of GeneralUser GS 2.0.3 (about 4.3 MB), into the app as the resource `AlphaTab.SoundFont.default.sf3`. The controls look it up in the entry assembly and then in the loaded assemblies, so it is found with single-file publishing, trimming and .NET MAUI.

## Which projects embed it

The MSBuild property `AlphaTabDefaultSoundFont` decides per project:

- unset: apps (`OutputType` `Exe` or `WinExe`, and .NET for Android apps) and test projects embed the SoundFont, class libraries do not
- `true`: the project embeds it, e.g. a plugin library a host application loads
- `false`: the project does not embed it

## Opting out

An app that loads a SoundFont of its own sets the property in its project file:

```xml
<PropertyGroup>
    <AlphaTabDefaultSoundFont>false</AlphaTabDefaultSoundFont>
</PropertyGroup>
```

Without the default SoundFont the controls start without one: the synthesizer stays silent until the app loads a SoundFont, e.g. with `AlphaTabApi.LoadSoundFont`. Backing tracks and external media play as before.

## Licence

The SoundFont is licensed under the GeneralUser GS License v2.0 (`soundfont/default-LICENSE.txt`), see `THIRD-PARTY-NOTICES.txt` and `soundfont/default-README.md`. alphaTab itself is licensed under the Mozilla Public License 2.0.
