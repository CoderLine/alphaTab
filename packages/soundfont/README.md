# @coderline/alphatab-soundfont

Builds alphaTab's own General MIDI SoundFont from typed manifests. The output is a reproducible SF2/SF3 pair per output size (`small`, `medium`). Private; not published.

## Usage

```
npm run build-bank -w packages/soundfont                      # all outputs into packages/soundfont/out
npm run build-bank -w packages/soundfont -- --output small    # one output
npm run prepare-sources -w packages/soundfont -- --manifest pilot   # fetch sources, derive masters
npm run build-bank -w packages/soundfont -- --manifest pilot  # the pilot bank (default: demo)
npm run measure -w packages/soundfont -- out/<bank>.sf3       # per-program loudness vs. the reference curve
npm run calibrate -w packages/soundfont -- --manifest pilot out/<bank>.sf3   # InitialAttenuation change per program to meet the reference
npm run listen -w packages/soundfont -- --banks <[label=]a.sf3[+b.sf3...],...> --songs <a.mid,b.gp,...> --out <dir>
npm test -w packages/soundfont
```

`calibrate` also accepts the JSON that `measure --json` writes. It only prints suggestions: alphaSynth and FluidSynth scale `InitialAttenuation` by 0.4, so 25 cB change the level by 1 dB.

`listen` renders every song with every bank through alphaSynth (`MidiSequencer`, GS reverb Hall 2 + chorus 1, 44.1 kHz). MIDI files are played as they are; Guitar Pro, MusicXML and other scores go through alphaTab's importer and MIDI generator. `--phrase <program,...>` adds a built-in solo phrase per program (chords for pianos, organs, guitars, strings and pads, a lead line otherwise). Each render gets one gain to −16 LUFS, lowered where the true peak would exceed −1 dBTP; no limiter is applied. The renders are written as Ogg Vorbis q6 (`<song>/<bank>.ogg`, or `<song>-<bank>.ogg` with `--flat`) with an `index.html` for A/B listening in a browser. `--original <song>=<recording>` copies a recording unchanged into the song's row. `a.sf3+b.sf3` loads a stack of banks in order: a later bank wins where two define the same bank and program, so `GeneralUser.sf3+pilot.sf3` plays a song's other programs from GeneralUser; the index names the stack. A run into an existing `--out` directory adds to its `renders.json` and index instead of replacing them.

`--out` and `--register` resolve relative to the directory the command is run from. The source register defaults to `AT_SOUNDFONT_REGISTER`, or to the built-in path.

## Sources and masters

Third-party masters are not stored in git. A manifest part lists, per master, the source file URL (pinned commit or release asset) and how the master is derived: sum of further files of the same take (e.g. the microphones of a drum hit), downmix, trim, DC removal, gain, peak normalisation per group, fades, and a crossfade into the loop. `prepare-sources` downloads each file into `cache/sources/`, checks it against the sha256 recorded in the part's `*.data.json` (the first fetch records it), and writes the masters into `masters/`. With `--analyze` it also runs the onset, loop (zero crossing and junction match) and tuning searches and stores their results in the data file; without it the stored results are used, so a clean checkout reproduces the same masters.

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
