# @coderline/alphatab-soundfont

Builds alphaTab's own General MIDI SoundFont from typed manifests. The output is a reproducible SF2/SF3 pair per output size (`small`, `medium`). Private; not published.

## Usage

```
npm run build-bank -w packages/soundfont                      # all outputs into packages/soundfont/out
npm run build-bank -w packages/soundfont -- --output small    # one output
npm run measure -w packages/soundfont -- out/<bank>.sf3       # per-program loudness vs. the reference curve
npm test -w packages/soundfont
```

`--out` and `--register` resolve relative to the directory the command is run from. The source register defaults to `AT_SOUNDFONT_REGISTER`, or to the built-in path.

## Gates

A build fails, and nothing is written, when any of these checks fails:

- **Licence:** every sample's source must be `cleared` in the source register. Material generated in code counts as the built-in own-work source.
- **Budget:** the SF3 size, the Vorbis stream count and the decoded PCM per preset (Int16 mono, as alphaSynth holds it) must stay within the limits of the output (`src/build/Budget.ts`).
- **Validation:** the bank must pass `Sf2Reader.parse` and `Sf2Reader.validate`, render audibly in alphaSynth, and load and render in fluidsynth without warnings.

Every build writes NOTICE, `provenance.json` (per sample: source, licence, licence snapshot, sha256 of the master) and a budget report next to the banks.

## Sample storage

A sample is stored as Vorbis only when its re-packed Ogg stream is smaller than its raw 16-bit PCM; otherwise it stays PCM. Uncompressed samples precede the Ogg streams in `smpl`. The re-packer (`src/vorbis`) rebuilds each stream's codebooks from the codewords it actually uses. It is lossless: the decoded PCM is identical, and the build checks this for every stream.

## Requirements

`ffmpeg` with libvorbis and `fluidsynth` on `PATH`.
