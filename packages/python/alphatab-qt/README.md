# alphatab-qt

A widget that shows and plays Guitar Pro, MusicXML, Capella, TablEdit and alphaTex files in PySide6 and PyQt6 applications.

> **This is an early preview.** The widget displays the web version of [alphaTab](https://alphatab.net) in Qt's browser view (QtWebEngine). A native Qt control is in development and will replace it, with a different API. Follow the work in [issue #3171](https://github.com/CoderLine/alphaTab/issues/3171).

## Install

Install it with the Qt binding your application uses:

```
pip install "alphatab-qt[pyside6]"
pip install "alphatab-qt[pyqt6]"
```

## Use the widget

```python
import sys

from PySide6.QtWidgets import QApplication
from alphatab_qt import ScoreWidget

app = QApplication(sys.argv)
widget = ScoreWidget("song.gp")
widget.resize(1000, 700)
widget.show()
sys.exit(app.exec())
```

With PyQt6, only the import of `QApplication` changes. The widget uses the binding that is already imported, otherwise the one that is installed. Import `alphatab_qt` before you create the `QApplication`, because QtWebEngine has to be loaded first.

`widget.open("other.gp")` shows another score. The user starts and stops playback with the buttons in the widget, and there is no Python API for the player yet.

## License

alphaTab is licensed under the [Mozilla Public License 2.0](https://github.com/CoderLine/alphaTab/blob/develop/LICENSE). PySide6 and PyQt6 have their own licenses.

The alphaTab logo in the score is the [attribution](https://alphatab.net/docs/attribution) and has to stay visible.
