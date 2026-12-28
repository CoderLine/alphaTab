# default.sf3: alphaTab's default SoundFont

This README covers `default.sf3` only, the default SoundFont of alphaTab. Its licence is [default-LICENSE.txt](./default-LICENSE.txt). Other SoundFonts that ship next to it, such as `sonivox.sf2` and `sonivox.sf3`, have their own README and licence files.

`default.sf3` is a reduced repack of GeneralUser GS 2.0.3 by S. Christian Collins: its General MIDI set as a compressed SoundFont (SF3).

- Author: S. Christian Collins, https://www.schristiancollins.com
- Original bank: GeneralUser GS 2.0.3, `GeneralUser-GS.sf2` of https://github.com/mrbumpy409/GeneralUser-GS at commit `684543d5e5efaef08d02be50dcda8d552478fa60` (sha256 `9575028c7a1f589f5770fccc8cff2734566af40cd26ed836944e9a5152688cfe`)
- Licence: [default-LICENSE.txt](./default-LICENSE.txt), the unchanged licence of the original bank (GeneralUser GS License v2.0)

The file name says what the file is for, not which bank it holds, so it stays the same when a later alphaTab version ships a different default bank. The INFO chunk of the file names the bank and its version.

## What was changed

- Only the General MIDI set is kept: the 128 programs of bank 0 and drum kit 0 (bank 128). The GS variation banks, the other drum kits and the samples only they use are removed: 129 of 287 presets, 189 of 324 instruments and 810 of 920 samples remain. Presets, instruments, generators, modulators and loop points are unchanged.
- Every sample is encoded from the original 16-bit PCM of the SF2 as Ogg Vorbis (libvorbis q0 to q6). Each sample gets the lowest quality at which every program or drum key that plays it, rendered in alphaSynth, stays within a masking model's threshold of the original (q6 where even q6 does not); the streams are re-packed losslessly. A sample whose stream would not be smaller than its PCM stays PCM (82 samples).
- The INFO chunk names the subset ("GeneralUser GS 2.0.3 (alphaTab GM subset)"), credits S. Christian Collins and carries the original licence text.

The result is 4.31 MB, against 32.3 MB of the original SF2 and 9.1 MB of the complete bank converted to SF3 (`website/static/files/soundfonts/GeneralUser-GS.v2.0.3.sf3`, the copy the alphaTab website plays).

## Rebuilding

The reduction is reproducible from the alphaTab repository: `packages/default-soundfont` pins the source and stores the quality per sample (`src/generaluser.quality.json`).

```
npm run build-default-soundfont
```

The command rebuilds `default.sf3`, `default-LICENSE.txt` and this README in place. `packages/default-soundfont/README.md` lists its requirements and describes how the qualities were searched and how to run the search again.

## Licence summary

GeneralUser GS may be used without restriction for music creation, private or commercial, and may be used in software projects, modified and repackaged. Its samples carry the usage rights of their sources, which allow full use in music production. The author asks that websites do not link directly to his download files: link to https://www.schristiancollins.com or provide a local copy, as alphaTab does with this file. The full terms are in [default-LICENSE.txt](./default-LICENSE.txt).

The licence covers this SoundFont only; alphaTab itself is licensed under the Mozilla Public License 2.0. It concerns applications that play with `default.sf3`; an application that loads a SoundFont of its own uses that SoundFont under its licence instead.
