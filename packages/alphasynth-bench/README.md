# @coderline/alphasynth-bench

Performance harnesses for the alphasynth engine. Not transpiled; drives the engine only through the
public `@coderline/alphasynth` exports.

## Node real-time-factor bench (`src/node/rtf.bench.ts`)

```
npm run bench -w packages/alphasynth-bench -- --quick          # gate mode, < 60 s
npm run bench -w packages/alphasynth-bench                     # full matrix, baseline mode (~8 min)
npm run bench:baseline -w packages/alphasynth-bench -- --provisional   # full run, also copied to baselines/<hostname>-node.json
node packages/alphasynth-bench/check-budgets.mjs <result.json>             # exit 1 on any budget miss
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

| family                              | dimensions                                                                                                                         |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `poly-n<N>-<bank>-<fx\|dry>-linear` | N ∈ {16, 32, 64, 128, 256} active voices; bank sf2/sf3; effects on (GS reverb Hall 2, chorus 1) / off (reverb and chorus disabled) |
| `song-<name>-<bank>-fx-linear`      | `Bad Apple`, `Canon Rock` (packages/comparison/test-data), `sf_spec_test.mid`; first 30 s (full)                                   |

Poly scenes mix piano (prog 0, re-triggered with seeded hold times), strings (prog 48, held, looping),
a filtered pad (prog 89, CC74 = 32, CC71 = 96, held) and GM drums on channel 10. A seeded (mulberry32)
driver tops voices up to N after every block, so runs are bit-identical for a given seed.
SF3 presets used by a scene are decoded before timing starts (decode cost is reported in `bankLoads`).

Cubic-interpolation scenes are listed under `skipped`: the interpolation mode is not selectable
through the public API (finding PERF-100).

Quick mode: sf2 only, effects on, all five voice counts (0.5 s × 10 runs each), first 8 s of Bad Apple.

### Output

`results/<timestamp>.json` (gitignored), validated against `schema/rtf.schema.json` before writing.
`schema/validate.mjs` is a dependency-free validator for the schema subset used.

### Budgets (`budgets.json`, initial proposal)

| id      | scenes                      | metric         | max                      |
| ------- | --------------------------- | -------------- | ------------------------ |
| rtf-64  | all poly scenes, 64 voices  | median RTF     | 0.05                     |
| rtf-256 | all poly scenes, 256 voices | median RTF     | 0.15                     |
| p99-64  | all poly scenes, 64 voices  | p99 block time | 0.9333 ms (0.35 × 2.667) |

Budgets are relative to the baseline machine; a budget that matches no scene counts as a miss.
Baselines marked `provisional: true` were recorded while other jobs were running and are not
authoritative.
