from alphatab_soundfont import default_soundfont


def test_default_soundfont() -> None:
    content = default_soundfont().read_bytes()
    assert content.startswith(b"RIFF")
    assert content[8:12] == b"sfbk"
