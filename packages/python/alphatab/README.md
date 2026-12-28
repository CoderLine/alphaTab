# alphatab

Shows and plays Guitar Pro, MusicXML, Capella, TablEdit and alphaTex files.

> **This is an early preview.** The real alphaTab library for Python is in development: load, inspect, change and convert scores, render them, and generate MIDI and audio from Python code. It will replace what this package does today. Follow the work in [issue #3171](https://github.com/CoderLine/alphaTab/issues/3171).

[alphaTab](https://alphatab.net) is a music notation and guitar tablature library for the web, .NET and Android. This preview puts its web version into a page for your browser.

## Open a score

```
pip install alphatab
python -m alphatab song.gp
```

The browser opens a page with the sheet music and buttons to play it, pause it and choose the track. The page is a single HTML file with everything in it: it needs no internet connection, and nothing is uploaded.

The page is written to the temporary folder. With `--output` you choose the file, for example to keep the page or to send it to someone:

```
python -m alphatab song.gp --output song.html
```

Use `--output` with a file in your home folder also if your browser does not find the page. Browsers installed as a snap or Flatpak, such as Firefox on Ubuntu, cannot read the temporary folder.

## From Python

`create_preview` writes the page and returns its path. The function exists only in the preview versions of this package:

```python
from alphatab.preview import create_preview

page = create_preview("song.gp", "song.html")
print(page.as_uri())
```

To show a score in a PySide6 or PyQt6 application, use [alphatab-qt](https://pypi.org/project/alphatab-qt/).

## License

alphaTab is licensed under the [Mozilla Public License 2.0](https://github.com/CoderLine/alphaTab/blob/develop/LICENSE). The package contains the music font [Bravura](https://github.com/steinbergmedia/bravura) (SIL Open Font License 1.1) and uses the SoundFont of [alphatab-soundfont](https://pypi.org/project/alphatab-soundfont/). A page you pass on contains all three.

The alphaTab logo in the score is the [attribution](https://alphatab.net/docs/attribution) and has to stay visible.
