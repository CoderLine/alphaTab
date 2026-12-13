# GeneralUser GS (alphaTab GM subset)

`GeneralUser-GS-GM.sf3` is alphaTab's default SoundFont. It is a reduced repack of GeneralUser GS 2.0.3 by S. Christian Collins.

- Author: S. Christian Collins, https://www.schristiancollins.com
- Original bank: GeneralUser GS 2.0.3, `GeneralUser-GS.sf2` of https://github.com/mrbumpy409/GeneralUser-GS at commit `684543d5e5efaef08d02be50dcda8d552478fa60` (sha256 `9575028c7a1f589f5770fccc8cff2734566af40cd26ed836944e9a5152688cfe`)
- Licence: [LICENSE.txt](./LICENSE.txt), the unchanged licence of the original bank (GeneralUser GS License v2.0)

## What was changed

- Only the General MIDI set is kept: the 128 programs of bank 0 and drum kit 0 (bank 128). The GS variation banks, the other drum kits and the samples only they use are removed: 129 of 287 presets, 189 of 324 instruments and 810 of 920 samples remain. Presets, instruments, generators, modulators and loop points are unchanged.
- Every sample is encoded from the original 16-bit PCM of the SF2 as Ogg Vorbis (libvorbis q0 to q6). Each sample gets the lowest quality at which every program or drum key that plays it, rendered in alphaSynth, stays within a masking model's threshold of the original (q6 where even q6 does not); the streams are re-packed losslessly. A sample whose stream would not be smaller than its PCM stays PCM (82 samples).
- The INFO chunk names the subset ("GeneralUser GS 2.0.3 (alphaTab GM subset)"), credits S. Christian Collins and carries the original licence text.

The result is 4.31 MB, against 32.3 MB of the original SF2 and 9.1 MB of the complete bank as SF3.

## Rebuilding

The reduction is reproducible from the alphaTab repository: `packages/soundfont` pins the source and stores the quality per sample (`src/reduce/manifests/`).

```
npm run reduce-bank -w packages/soundfont -- --out out/generaluser
```

See `packages/soundfont/README.md`, section "Reducing an existing bank", for how the qualities were searched and how to run the search again.

## Licence summary

GeneralUser GS may be used without restriction for music creation, private or commercial, and may be used in software projects, modified and repackaged. Its samples carry the usage rights of their sources, which allow full use in music production. The author asks that websites do not link directly to his download files: link to https://www.schristiancollins.com or provide a local copy, as alphaTab does with this file. The full terms are in [LICENSE.txt](./LICENSE.txt).
