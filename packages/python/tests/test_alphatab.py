import base64
import json
import tempfile
from collections.abc import Callable
from html.parser import HTMLParser
from pathlib import Path

import pytest

from alphatab.__main__ import main
from alphatab.preview import create_preview


class Scripts(HTMLParser):
    """Collects the text of the script elements, as a browser would find them."""

    def __init__(self, page: Path) -> None:
        super().__init__()
        self.scripts: list[str] = []
        self.feed(page.read_text("utf-8"))

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "script":
            self.scripts.append("")

    def handle_data(self, data: str) -> None:
        if self.lasttag == "script":
            self.scripts[-1] += data


@pytest.fixture
def opened(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    urls: list[str] = []
    monkeypatch.setattr("webbrowser.open", urls.append)
    return urls


def test_page_contains_score_and_assets(tmp_path: Path) -> None:
    score = tmp_path / "song.gp"
    score.write_bytes(b"\x00</script>\xff")
    page = create_preview(score, tmp_path / "song.html")
    assert page == tmp_path / "song.html"
    data = json.loads(Scripts(page).scripts[0])
    assert base64.b64decode(data["score"]) == score.read_bytes()
    assert b"alphaTab" in base64.b64decode(data["script"])
    assert base64.b64decode(data["font"]).startswith(b"wOF2")
    assert base64.b64decode(data["soundfont"]).startswith(b"RIFF")


# "/" cannot be part of a file name, "<!--<script>" changes how browsers read the rest of a script element
@pytest.mark.parametrize("name", ["<!--<script>.gp", '"><img src=x onerror=alert(1)>.gp', "{{DATA}} & 'ü'.gp"])
def test_file_name_stays_data(tmp_path: Path, name: str) -> None:
    score = tmp_path / name
    try:
        score.touch()
    except OSError:
        pytest.skip("the file system does not allow this name")
    scripts = Scripts(create_preview(score, tmp_path / "page.html")).scripts
    assert len(scripts) == 2
    assert "<" not in scripts[0]
    assert json.loads(scripts[0])["name"] == name


@pytest.mark.parametrize("link", [None, Path.symlink_to, Path.hardlink_to])
def test_command_keeps_score(
    tmp_path: Path, opened: list[str], capsys: pytest.CaptureFixture[str], link: Callable[[Path, Path], None] | None
) -> None:
    score = output = tmp_path / "song.gp"
    score.write_bytes(b"score")
    if link:
        output = tmp_path / "link.gp"
        try:
            link(output, score)
        except OSError:
            pytest.skip("the system does not allow this link")
    with pytest.raises(SystemExit) as error:
        main([str(score), "--output", str(output)])
    assert error.value.code == 2
    assert "overwrite the score" in capsys.readouterr().err
    assert score.read_bytes() == b"score"
    assert not opened


def test_command_opens_temporary_page(
    tmp_path: Path, opened: list[str], monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    score = tmp_path / "song.gp"
    score.touch()
    main([str(score)])
    page = Path(capsys.readouterr().out.strip())
    assert page.parent == tmp_path.resolve()
    assert opened == [page.as_uri()]


def test_command_reports_missing_file(
    tmp_path: Path, opened: list[str], capsys: pytest.CaptureFixture[str]
) -> None:
    with pytest.raises(SystemExit):
        main([str(tmp_path / "missing.gp")])
    assert "missing.gp" in capsys.readouterr().err
    assert not opened
