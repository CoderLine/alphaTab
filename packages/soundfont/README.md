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
npm run reduce-bank -w packages/soundfont -- --out out/generaluser   # alphaTab's default SoundFont, see below
npm run listen -w packages/soundfont -- --banks <[label=]a.sf3[+b.sf3...],...> --songs <a.mid,b.gp,...> --out <dir>
npm test -w packages/soundfont
```

`calibrate` also accepts the JSON that `measure --json` writes. It only prints suggestions: alphaSynth and FluidSynth scale `InitialAttenuation` by 0.4, so 25 cB change the level by 1 dB.

The loudness target of every program and drum key is the reference (GeneralUser GS) minus `ReferenceOffsetDb` (`src/measure/Calibrate.ts`), 6 dB: the smallest offset, capped at 6 dB, at which the loudest pilot sounds (the kicks) reach their target from a single zone with `InitialAttenuation` ≥ 0. The bank as a whole plays that much quieter than GeneralUser; the level relations between programs are GeneralUser's. `measure` and `calibrate` report deltas against this target; `calibrate` covers the melodic presets and the keys of kit 128:0, and counts only the instruments of the output the bank file is named after (`-small`/`-medium`, or `--output`).

`listen` renders every song with every bank through alphaSynth (`MidiSequencer`, GS reverb Hall 2 + chorus 1, 44.1 kHz). MIDI files are played as they are; Guitar Pro, MusicXML and other scores go through alphaTab's importer and MIDI generator. `--phrase <program,...>` adds a built-in solo phrase per program (chords for pianos, organs, guitars, strings and pads, a lead line otherwise). Each render gets one gain to −16 LUFS, lowered where the true peak would exceed −1 dBTP; no limiter is applied. The renders are written as Ogg Vorbis q6 (`<song>/<bank>.ogg`, or `<song>-<bank>.ogg` with `--flat`) with an `index.html` for A/B listening in a browser: a static page (works from `file://`) that shows one song at a time with one transport (play/pause, seek bar, volume) and one button per bank (keys 1-9; space plays, arrow keys seek 5 s). All renders of a song play on one clock, so switching banks keeps the position; an original recording keeps the absolute time. A list of native players, one per bank, follows. `--original <song>=<recording>` copies a recording unchanged into the song's row. `a.sf3+b.sf3` loads a stack of banks in order: a later bank wins where two define the same bank and program, so `GeneralUser.sf3+pilot.sf3` plays a song's other programs from GeneralUser; the index names the stack. A run into an existing `--out` directory adds to its `renders.json` and index instead of replacing them.

`--out` and `--register` resolve relative to the directory the command is run from. The source register defaults to `AT_SOUNDFONT_REGISTER`, or to the built-in path.

## Sources and masters

Third-party masters are not stored in git. A manifest part lists, per master, the source file URL (pinned commit or release asset; of a zip archive only the named entry is read, by HTTP range requests, and its sha256 is recorded under `<url>#<entry>`) and how the master is derived: sum of further files of the same take (e.g. the microphones of a drum hit, each shifted by its lag and polarity against the first), downmix, trim, DC removal, gain, compression (feed-forward, threshold relative to the master's peak, look-ahead), peak limiting, peak normalisation per group, fades, re-amping of a direct (DI) recording (a soft clipper at 4× the sample rate between a fixed pre-emphasis and a fixed speaker-cabinet response), and a crossfade into the loop. `prepare-sources` downloads each file into `cache/sources/`, checks it against the sha256 recorded in the part's `*.data.json` (the first fetch records it), and writes the masters into `masters/`. With `--analyze` it also runs the onset, microphone alignment (lag and polarity per microphone pair from the correlation of the first 5 ms, pooled over the takes of a piece; incoherent pairs stay as recorded), loop (zero crossing and junction match) and tuning searches and stores their results in the data file; without it the stored results are used, so a clean checkout reproduces the same masters.

## Gates

A build fails, and nothing is written, when any of these checks fails:

- **Licence:** every sample's source must be `cleared` in the source register. Material generated in code counts as the built-in own-work source.
- **Budget:** the SF3 size, the Vorbis stream count and the decoded PCM per preset (Int16 mono, as alphaSynth holds it) must stay within the limits of the output (`src/build/Budget.ts`).
- **Validation:** the bank must pass `Sf2Reader.parse` and `Sf2Reader.validate`, render audibly in alphaSynth, and load and render in fluidsynth without warnings.

Every build writes NOTICE, `provenance.json` (per sample: source, licence, licence snapshot, sha256 of the master) and a budget report next to the banks.

## Loops and stereo

`flattenLoop` on a master makes its loop level-stationary: from the start of the loop crossfade on, the master is scaled by the inverse of its smoothed RMS envelope, so a loop on a decaying note repeats without a level jump; the decay rate of the late decay is stored in the part's data file, and `loopEnvelope` hands the decay to the SF2 volume envelope from there on.

A stereo master becomes a linked left/right sample pair whose zones are panned `stereoWidth` (default 500) to either side of the zone's pan, clamped to ±500; a negative width swaps the channels. An output's `mono` sample option stores the mean of both channels instead, scaled to the pair's peak.

## Sample storage

A sample is stored as Vorbis only when its re-packed Ogg stream is smaller than its raw 16-bit PCM; otherwise it stays PCM. Uncompressed samples precede the Ogg streams in `smpl`. The re-packer (`src/vorbis`) rebuilds each stream's codebooks from the codewords it actually uses. It is lossless: the decoded PCM is identical, and the build checks this for every stream.

## Reducing an existing bank

alphaTab's bundled default SoundFont (`packages/alphatab/font/generaluser/GeneralUser-GS-GM.sf3`) is GeneralUser GS 2.0.3 reduced to the General MIDI programs of bank 0 and drum kit 128:0. A reduce manifest (`src/reduce/manifests/GeneralUser.ts`) pins the source bank and its licence (URL at a commit, sha256), the presets kept, the INFO of the result and the libvorbis quality of every kept sample (`generaluser.quality.json`). Rebuilding it needs no measurement:

```
npm run reduce-bank -w packages/soundfont -- --out out/generaluser
```

This downloads the source into `cache/sources/` (rejected when the sha256 differs), keeps the presets with the instruments and samples they use, encodes each sample from the original PCM with libvorbis at its stored quality, re-packs the streams losslessly, applies the storage rule and writes `GeneralUser-GS-GM.sf3` and `LICENSE.txt`. With libvorbis 1.3.7 (through ffmpeg 8.1) the bank is byte-identical to the shipped one; another libvorbis version can encode differently.

The stored qualities come from a closed-loop search. `reduce-compare` renders every item with a reference and a candidate bank through alphaSynth and compares them with a PEAQ-style masking model (`src/reduce/Compare.ts`); an item passes when at most 1 % of its audible frames have a band whose noise exceeds the mask by more than 1.5 dB and its total noise-to-mask ratio is at most −10 dB. The items are a solo phrase per program (3 keys × 3 velocities and a triad) and every key 27-87 of the drum kit at 3 velocities. Each sample gets the lowest quality from which on every item that plays it passes at that and every higher quality; an item that fails even at q6 asks for q6, a sample no item plays gets q4. To run the search again:

```
npm run reduce-bank -w packages/soundfont -- --steps 3 --qualities 0,1,2,3,4,5,6 --out out/gu-search
npm run reduce-compare -w packages/soundfont -- --reference cache/sources/generaluser/<commit>/GeneralUser-GS.sf2 --banks q0=out/gu-search/step3-gm-q0.sf3,q1=out/gu-search/step3-gm-q1.sf3,...,q6=out/gu-search/step3-gm-q6.sf3 --phrases --out out/gu-search/phrases.json
npm run reduce-bank -w packages/soundfont -- --steps closed-loop --verdicts out/gu-search/phrases.json --out out/gu-search
cp out/gu-search/closed-loop-quality.json src/reduce/manifests/generaluser.quality.json
```

The `closed-loop` step reads only the rows of banks labelled `q<n>`. `reduce-compare --songs <a.gp,...>` compares whole songs with GS reverb and chorus as alphaTab plays them; `--memory` reports the decoded PCM and decode time per song. Steps `1` and `2` (the kept presets with the source's own SF3 streams, unchanged and re-packed) also need `--sf3 <GeneralUser-GS.sf3>`.

## Requirements

`ffmpeg` with libvorbis and `fluidsynth` on `PATH`.
