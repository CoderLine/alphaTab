# alphatab-soundfont

The default SoundFont of [alphaTab](https://alphatab.net): the 128 General MIDI instruments and the standard drum kit of GeneralUser GS 2.0.3 in one 4.3 MB file.

It is a compressed SoundFont (SF3, with Ogg Vorbis samples). You can use it with any synthesizer that reads this format, without alphaTab.

```
pip install alphatab-soundfont
```

```python
from alphatab_soundfont import default_soundfont

path = default_soundfont()
print(path, path.stat().st_size)
```

The [alphatab](https://pypi.org/project/alphatab/) package installs and uses it automatically. alphaTab for Python is in development, see [issue #3171](https://github.com/CoderLine/alphaTab/issues/3171).

## License

The SoundFont is by [S. Christian Collins](https://www.schristiancollins.com/generaluser.php) and licensed under the GeneralUser GS License v2.0: free to use for music and in software, private or commercial, and to modify. The license text is part of the package. `default-README.md`, next to the SoundFont, lists what was changed from the original.

The Python code is licensed under the [Mozilla Public License 2.0](https://github.com/CoderLine/alphaTab/blob/develop/LICENSE).
