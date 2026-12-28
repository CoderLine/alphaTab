"""Shows and plays a score in a web page."""

import json
import os
import tempfile
from base64 import b64encode
from importlib.resources import files
from pathlib import Path
from shutil import SameFileError

from alphatab_soundfont import default_soundfont

__all__ = ["create_preview"]


def create_preview(score: str | os.PathLike[str], output: str | os.PathLike[str] | None = None) -> Path:
    """Write a web page that shows and plays a score, and return its absolute path.

    The page is one HTML file of about 8 MB that needs no other file and no network.

    :param score: a file in any format alphaTab loads, such as Guitar Pro, MusicXML, Capella, TablEdit or alphaTex
    :param output: the HTML file to write; by default a new file in the temporary folder, which is not deleted
    :raises shutil.SameFileError: if ``output`` is the score itself
    """
    score = Path(score)
    if output is not None and Path(output).exists() and score.samefile(output):
        raise SameFileError(f"The output would overwrite the score: {output}")
    package = files("alphatab")
    data = {
        "name": score.name,
        "score": _base64(score.read_bytes()),
        "script": _base64(package.joinpath("assets/alphaTab.min.js").read_bytes()),
        "font": _base64(package.joinpath("assets/Bravura.woff2").read_bytes()),
        "soundfont": _base64(default_soundfont().read_bytes()),
    }
    template = package.joinpath("preview.html").read_text("utf-8")
    # without "<" the file name cannot end the script element that holds the data
    page = template.replace("{{DATA}}", json.dumps(data).replace("<", "\\u003c"))

    if output is None:
        handle, output = tempfile.mkstemp(prefix="alphatab-", suffix=".html")
        os.close(handle)
    path = Path(output).resolve()
    path.write_text(page, "utf-8")
    return path


def _base64(content: bytes) -> str:
    return b64encode(content).decode("ascii")
