"""The default SoundFont of alphaTab."""

from pathlib import Path

__all__ = ["default_soundfont"]


def default_soundfont() -> Path:
    """Return the path of the default SoundFont, a General MIDI bank in the SF3 format."""
    return Path(__file__).with_name("default.sf3")
