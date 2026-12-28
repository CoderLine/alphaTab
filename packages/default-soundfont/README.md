# @coderline/alphatab-default-soundfont

Builds alphaTab's default SoundFont, `packages/alphatab/font/generaluser/default.sf3`, from GeneralUser GS 2.0.3 by S. Christian Collins. Private; not published. Nothing in CI builds, lints or tests this package: it runs by hand when the default SoundFont should change, and it writes its result into the repository.

## Building

```
npm run build-default-soundfont
```

The command, run from the repository root:

1. downloads `GeneralUser-GS.sf2` and its `LICENSE.txt` from the pinned commit of https://github.com/mrbumpy409/GeneralUser-GS into `cache/` when they are not there yet, and rejects a file whose sha256 differs from the pinned one (`src/GeneralUser.ts`);
2. keeps the presets of bank 0 programs 0–127 and drum kit 128:0, with the instruments and samples they reference, in their original order; generators, modulators and loop points are copied unchanged;
3. encodes every kept sample from its original 16-bit PCM with libvorbis at the quality stored for it in `src/generaluser.quality.json`;
4. re-packs each stream losslessly (`src/vorbis`): the codebooks are rebuilt from the codewords the stream actually uses; the re-packed stream must decode to the same PCM as the encoder's stream in alphaSynth and in libvorbis, otherwise the build fails;
5. applies the storage rule: a sample is stored as Vorbis only when its re-packed stream is smaller than its raw 16-bit PCM, otherwise as PCM; the PCM samples precede the Ogg streams in `smpl`, which is padded to an even size;
6. writes the INFO chunk: the name of the subset, the credit to S. Christian Collins and the original licence text;
7. checks that alphaSynth reads the result (`Sf2Reader.parse` and `Sf2Reader.validate`) as an SF3 whose samples match what was written;
8. writes `default.sf3`, `default-LICENSE.txt` (the source's licence, unchanged) and `default-README.md` into `packages/alphatab/font/generaluser/`, and nothing anywhere else outside `cache/`.

A clean checkout rebuilds the committed `default.sf3` byte for byte with libvorbis 1.3.7 (through ffmpeg 8.1); another libvorbis version can encode differently. `git status` shows whether a rebuild changed anything.

`--fluidsynth` (`npm run build-default-soundfont -- --fluidsynth`) also loads the result in the `fluidsynth` CLI, which decodes every sample at load time, and fails on any error it reports. Its warning that invalid sample loops were sanitized concerns loops of the original bank, which are kept unchanged.

The encoded streams are cached in `cache/vorbis/` by sample content and quality; deleting `cache/` makes the next build start from scratch.

## Searching the qualities again

The stored qualities come from a closed-loop search, which has to run again only when the source bank changes:

```
npm run search-qualities -w packages/default-soundfont
npm run build-default-soundfont
```

`search-qualities` encodes every kept sample at libvorbis q0 to q6 and renders each item with the uncompressed source SF2 and with each of the seven candidate banks through alphaSynth (no reverb or chorus). The items are a phrase per program of bank 0 (three keys of the program's register at velocities 63, 95 and 111, then a triad for programs that play chords) and every key 27–87 of drum kit 128:0 at velocities 40, 80 and 110. A Bark-band masking model (`src/search/Compare.ts`) compares each render with the reference: an item passes when at most 1 % of its audible frames have a band whose noise exceeds the mask by more than 1.5 dB and its total noise-to-mask ratio is at most −10 dB. Each sample gets the lowest quality from which on every item that plays it passes at that and every higher quality; an item that fails even at q6 asks for q6, and a sample no item plays gets q4. The result replaces `src/generaluser.quality.json`.

## Requirements

`ffmpeg` with the libvorbis encoder and decoder, and `curl`, on `PATH`; the build stops with an error naming what is missing. `fluidsynth` only for `--fluidsynth`.

## Checks

`npm run check -w packages/default-soundfont` type-checks and lints the package; `npm test -w packages/default-soundfont` runs its tests (bank reduction, quality assignment, masking model and the lossless re-pack round trip, the latter with ffmpeg). Both run by hand only.

## Provenance and licence

The source bank and its licence are downloaded from the pinned commit and checked against their sha256 (`src/GeneralUser.ts`). GeneralUser GS is licensed under the GeneralUser GS License v2.0, which allows modification and redistribution; the build ships that licence unchanged as `default-LICENSE.txt` next to the bank, and `default-README.md` states the origin and what was changed. The code of this package is licensed under the MPL-2.0.
