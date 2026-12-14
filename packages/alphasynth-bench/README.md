# @coderline/alphasynth-bench

Performance harnesses for the alphasynth engine. Not transpiled; drives the engine only through the
public `@coderline/alphasynth` exports.

## Release-end check (`src/check/release-end.mjs`)

```
npm run check:release-end -w packages/alphasynth-bench               # exit 1 when a gate fails (~1.5 min)
npm run check:release-end -w packages/alphasynth-bench -- --song <file.mid> --json <out.json>
```

The volume envelope ends a voice at 71 dB of attenuation instead of SF2's 96 dB. The check renders
each song with the engine as it is and with a reference build whose envelope ends at 96 dB (the
`Envelope._endCb` constant rewritten at bundle time), with effects on (GS reverb Hall 2, chorus 1)
and off, and requires for every render:

| gate | metric                                                                 | limit                                            |
| ---- | ---------------------------------------------------------------------- | ------------------------------------------------ |
| a    | peak of the deviation                                                  | ≤ −60 dBFS                                       |
| b    | deviation energy relative to the reference signal                      | ≤ −80 dB                                         |
| c    | per 2048-frame window, deviation energy (approximate masked threshold) | ≥ 30 dB below the window's signal, or < −90 dBFS |

Songs, all from [`test-data`](test-data/README.md): `fight-harder` (`r0rque-fight-harder.mid`, 16
channels with drums), the distortion guitar of `resprenselessness` (`korp-resprenselessness.mid`,
channel 2 only), `dichterliebe-01` (`openscore-dichterliebe-01.mxl`, voice and piano with sustain
pedal, converted through alphaTab's importer and MIDI generator), `main-code` (`korp-main-code.mid`)
and `theme-song` (`nene-theme-song-8bit.mid`).
The check renders with `FluidR3Mono_GM.sf3`, decoding the presets each song selects first. At 71 dB
the narrowest margins are 0.2 dB (gate b, `resprenselessness` solo, −80.2 dB with and without
effects) and 1.3 dB (gate c, end of `fight-harder` without effects); at 70 dB gate b fails
(`resprenselessness` solo, −79.3 dB with and without effects, and `main-code` with effects,
−79.9 dB).

## Vorbis PCM check (`src/check/vorbis-pcm.ts`)

```
npm run check:vorbis-pcm -w packages/alphasynth-bench                 # exit 1 when a hash differs (~5 s)
npm run check:vorbis-pcm -w packages/alphasynth-bench -- --runs 5     # best decode time of 5 runs
```

Decodes every compressed stream of `FluidR3Mono_GM.sf3` (1037 streams), alphaTab's `default.sf3`
(728) and the website's `GeneralUser-GS.v2.0.3.sf3` (920) to the first channel, as the sound bank
manager does, and compares a SHA-256 over the Int16 PCM of each bank (little endian, sample-header
order) with the recorded one. Decoder changes that are meant to be bit-exact, such as speed-ups, must
keep all three hashes. The C# and Kotlin builds of the decoder produce the same PCM.

## Node real-time-factor bench (`src/node/rtf.bench.ts`)

```
npm run bench -w packages/alphasynth-bench -- --quick          # gate mode, < 60 s
npm run bench -w packages/alphasynth-bench                     # full matrix, baseline mode (~1 min)
npm run bench:baseline -w packages/alphasynth-bench -- --provisional   # full run, also copied to baselines/<hostname>-node.json
npm run check-budgets -w packages/alphasynth-bench -- results/<timestamp>.json   # exit 1 on any budget miss
node packages/alphasynth-bench/check-budgets.mjs --schema-only <result.json>
```

Options: `--filter <substr>` (scene id), `--runs N`, `--seconds S` (poly scenes), `--song-seconds S`,
`--out <file>`, `--baseline`, `--provisional` (marks a run taken on a non-quiet machine).

### What is measured

- Target: AudioWorklet quantum, 128 frames at 48 kHz = **2.667 ms** per block.
- Each block's timed region is the event step (poly driver note-ons/offs or `MidiSequencer.advance`)
  plus `Synthesizer.synthesize` for 128 frames, timed with `process.hrtime.bigint()`.
- **RTF** = summed block time / rendered audio time, per run; the report gives the median over runs.
  Block-time stats (median/p95/p99/max) pool all blocks of all measured runs.
- `activeVoices` samples `Synthesizer.activeVoiceCount` after every block.
- Warm-up runs are discarded; `gc()` (via `--expose-gc`) runs before every measured run.
- Environment: CPU model/count, Node/V8 version, git sha + whether `packages/alphasynth/src` is
  dirty, cpufreq governor(s), ACPI platform profile, load average.

### Scenes

| family                                | dimensions                                                                                                                                            |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `poly-n<N>-<bank>-<fx\|dry>-<interp>` | N ∈ {16, 32, 64, 128, 256} active voices; bank sf3 (`FluidR3Mono_GM.sf3`); effects on (GS reverb Hall 2, chorus 1) / off (reverb and chorus disabled) |
| `song-<name>-<bank>-fx-linear`        | `main-code`, `theme-song` ([test-data](test-data/README.md)), `sf-spec-test` (`sf_spec_test.mid`); first 30 s (full)                                  |

Poly scenes mix piano (prog 0, re-triggered with seeded hold times), strings (prog 48, held, looping),
a filtered pad (prog 89, CC74 = 32, CC71 = 96, held) and GM drums on channel 10. A seeded (mulberry32)
driver tops voices up to N after every block, so runs are bit-identical for a given seed.
SF3 presets used by a scene are decoded before timing starts (decode cost is reported in `bankLoads`).

Full mode renders every poly scene with linear and with cubic interpolation (`<interp>`).

Quick mode: effects on, all five voice counts (0.5 s × 10 runs each), first 8 s of `main-code` and `theme-song`.

### Output

`results/<timestamp>.json` (gitignored), validated against `schema/rtf.schema.json` before writing.
`schema/validate.mjs` is a dependency-free validator for the schema subset used.

### Budgets (`budgets.json`)

| id             | scenes                          | metric         | max      |
| -------------- | ------------------------------- | -------------- | -------- |
| rtf-64         | all poly scenes, 64 voices      | median RTF     | 0.0710   |
| rtf-256        | all poly scenes, 256 voices     | median RTF     | 0.281    |
| p99-64         | all poly scenes, 64 voices      | p99 block time | 0.262 ms |
| rtf-main-code  | `song-main-code-sf3-fx-linear`  | median RTF     | 0.0394   |
| p99-main-code  | `song-main-code-sf3-fx-linear`  | p99 block time | 0.293 ms |
| rtf-theme-song | `song-theme-song-sf3-fx-linear` | median RTF     | 0.0457   |
| p99-theme-song | `song-theme-song-sf3-fx-linear` | p99 block time | 0.327 ms |

The budgets are the medians of five full runs on the baseline machine (`baselines/senku-node.json`,
Intel Core Ultra 7 258V, 2026-11-08) + 20 %; where a metric varied by more than 20 % between runs,
the highest value of a run at normal load + 20 %. The slowest scene a budget matches sets its limit.
A budget matches a scene when every `match` field equals the scene's field in the result; a budget
that matches no scene counts as a miss. They hold for quick and full runs on the baseline machine
and are not portable to other machines. Baselines marked `provisional: true` were recorded while
other jobs were running and are not authoritative.
