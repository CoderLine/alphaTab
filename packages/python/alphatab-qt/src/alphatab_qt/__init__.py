"""Early preview of alphaTab for Qt: a widget for PySide6 and PyQt6 that shows and plays a score."""

import os
import sys
from importlib import import_module
from importlib.util import find_spec
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import TYPE_CHECKING

from alphatab.preview import create_preview

__all__ = ["ScoreWidget"]


def _find_binding() -> str:
    bindings = ("PySide6", "PyQt6")
    for binding in bindings:
        if f"{binding}.QtCore" in sys.modules:
            return binding
    for binding in bindings:
        if find_spec(binding):
            return binding
    raise ImportError(
        'alphatab-qt needs PySide6 or PyQt6: pip install "alphatab-qt[pyside6]" or pip install "alphatab-qt[pyqt6]"'
    )


if TYPE_CHECKING:
    from PySide6.QtCore import QUrl
    from PySide6.QtWebEngineCore import QWebEngineSettings
    from PySide6.QtWebEngineWidgets import QWebEngineView
    from PySide6.QtWidgets import QVBoxLayout, QWidget
else:
    _binding = _find_binding()
    try:
        QWebEngineView = import_module(f"{_binding}.QtWebEngineWidgets").QWebEngineView
    except ModuleNotFoundError as error:
        raise ImportError(
            f'alphatab-qt needs the QtWebEngine of {_binding}: pip install "alphatab-qt[{_binding.lower()}]"'
        ) from error
    QWebEngineSettings = import_module(f"{_binding}.QtWebEngineCore").QWebEngineSettings
    QUrl = import_module(f"{_binding}.QtCore").QUrl
    _widgets = import_module(f"{_binding}.QtWidgets")
    QVBoxLayout, QWidget = _widgets.QVBoxLayout, _widgets.QWidget


class ScoreWidget(QWidget):
    """Shows a score with buttons to play it.

    Playback starts when the user clicks *Play* in the widget.
    """

    def __init__(self, score: str | os.PathLike[str] | None = None, parent: QWidget | None = None) -> None:
        """Create the widget, showing ``score`` if given (see :meth:`open`)."""
        super().__init__(parent)
        self._directory = TemporaryDirectory(prefix="alphatab-qt-")
        self.destroyed.connect(self._directory.cleanup)
        self._view = QWebEngineView(self)
        # the page contains everything it needs
        self._view.settings().setAttribute(QWebEngineSettings.WebAttribute.LocalContentCanAccessFileUrls, False)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.addWidget(self._view)
        if score is not None:
            self.open(score)

    def open(self, score: str | os.PathLike[str]) -> None:
        """Show the score of a file in any format alphaTab loads, in place of the current one."""
        page = create_preview(score, Path(self._directory.name, "score.html"))
        self._view.load(QUrl.fromLocalFile(str(page)))
