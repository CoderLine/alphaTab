import os
import subprocess
import sys
from importlib.util import find_spec
from pathlib import Path

import pytest

SCORE = Path(__file__).parents[2] / "alphatab/test-data/guitarpro5/nightwish.gp5"

# Shows two scores in turn and prints the binding and the title of each score once it is rendered and playable.
APPLICATION = """
import sys
from importlib import import_module

binding, *scores = sys.argv[1:]
QtCore = import_module(f"{binding}.QtCore")
from alphatab_qt import ScoreWidget

app = import_module(f"{binding}.QtWidgets").QApplication(sys.argv[:1])
widget = ScoreWidget(scores.pop(0))
widget.resize(900, 600)
widget.show()
print(type(widget).__mro__[1].__module__)

def check():
    script = "window.api?.isReadyForPlayback && document.querySelector('#score svg') ? document.title : ''"
    widget._view.page().runJavaScript(script, report)

def report(title):
    if title:
        print(title, flush=True)
        if not scores:
            app.quit()
            return
        widget.open(scores.pop(0))
    QtCore.QTimer.singleShot(200, check)

check()
app.exec()
"""


def run(*arguments: str) -> subprocess.CompletedProcess[str]:
    environment = {**os.environ, "QT_QPA_PLATFORM": "offscreen", "QTWEBENGINE_CHROMIUM_FLAGS": "--disable-gpu"}
    return subprocess.run(
        [sys.executable, "-c", *arguments], capture_output=True, encoding="utf-8", env=environment, timeout=120
    )


@pytest.mark.parametrize("binding", ["PySide6", "PyQt6"])
def test_widget_shows_scores(binding: str, tmp_path: Path) -> None:
    if not find_spec(binding):
        pytest.skip(f"{binding} is not installed")
    second = tmp_path / "second.atex"
    second.write_text('\\title "Second" . 3.3.4 | 5.3.4', "utf-8")
    result = run(APPLICATION, binding, str(SCORE), str(second))
    assert result.stdout.splitlines() == [
        f"{binding}.QtWidgets",
        "The crow, the owl and the dove",
        "Second",
    ], result.stderr


def test_error_without_binding() -> None:
    result = run("import sys; sys.modules.update(PySide6=None, PyQt6=None); import alphatab_qt")
    assert result.returncode == 1
    assert 'pip install "alphatab-qt[pyside6]"' in result.stderr
