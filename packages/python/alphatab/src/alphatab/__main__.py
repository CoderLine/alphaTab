"""``python -m alphatab song.gp`` opens a score in the web browser."""

import argparse
import webbrowser
from collections.abc import Sequence

from alphatab.preview import create_preview


def main(arguments: Sequence[str] | None = None) -> None:
    """Run the command line interface."""
    parser = argparse.ArgumentParser(prog="python -m alphatab", description="Show and play a score in the web browser.")
    parser.add_argument("score", help="a Guitar Pro, MusicXML, Capella, TablEdit or alphaTex file")
    parser.add_argument("-o", "--output", help="write the page to this HTML file instead of a temporary one")
    options = parser.parse_args(arguments)
    try:
        page = create_preview(options.score, options.output)
    except OSError as error:
        parser.error(str(error))
    print(page)
    webbrowser.open(page.as_uri())


if __name__ == "__main__":
    main()
