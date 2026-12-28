# Instructions for AI Agents working on `@coderline/alphasynth`

These rules apply to `packages/alphasynth/` and `packages/alphasynth-bench/`. The repository-wide
rules in the root [AGENTS.md](../../AGENTS.md) apply on top of them (disclosure, issue/PR rules,
documentation in `website/`); where both speak, the root file wins.

## What this is
A from-scratch SoundFont2/3 + GM/GS compliant software synthesizer in TypeScript, written in a
strict OOP style so that it transpiles to C# and Kotlin with alphaTab's transpiler.

The package is alphaTab's internal engine: private, never published, with **no public API**.
alphaTab exposes playback only through its own `IAlphaSynth`/`AlphaSynth`. Every class,
interface, enum and type alias in `src/core`, `src/player` and `src/webaudio` is tagged
`@internal`, there are no barrel files and no umbrella entry, and every consumer imports each type
from its defining module.

## Package structure

```
packages/
  alphasynth/                               @coderline/alphasynth
    src/
      alphaSynth.worker.ts                  # Web Worker entry (NOT transpiled)
      alphaSynth.worker.sf2.ts              # Web Worker entry without Vorbis (NOT transpiled)
      alphaSynth.worklet.ts                 # AudioWorklet entry (NOT transpiled)
      core/      — synthesizer engine (DSP, SF2 parsing, effects)
      player/    — MIDI, sequencer, ring buffer, worker handler
      webaudio/  — Web Audio API integration (AudioWorklet bindings)
    test/
      core/      — engine + DSP tests
      player/    — sequencer + worker + exporter tests
      test-helpers/ — shared test utilities (TestData, EventRecorder, …)
    test-data/
      core/      — SF2/SF3/MIDI/OGG fixtures
    platform/
      csharp/, kotlin/ — hand-written native hosts (thread host, outputs, SPSC audio sink) and their tests
      test-support/    — C#/Kotlin halves of the `@partial` test helpers (TestData)
    docs/        — ARCHITECTURE.md, GM-GS-FEATURE-MATRIX.md, reference/
  alphasynth-bench/                         @coderline/alphasynth-bench (perf harness, not transpiled)
```

**Dependency graph:** `core → player → webaudio` inside the package.

**Transpiled subfolders:** `src/core/` and `src/player/` are transpiled to C#/Kotlin. All code
conventions below apply to those plus their tests under `test/core/` and `test/player/`.
`src/webaudio/` and the worker/worklet entries are web-only and may use platform APIs freely.

**C#/Kotlin build:** alphaTab's transpile (`npm run build-csharp`, `npm run build-kotlin`) includes
`src/core`, `src/player`, `test/core`, `test/player` and `test/test-helpers` as source roots
(`packages/transpiler/src/TranspilerBase.ts`): they become `alphaTab.alphaSynth.core.*`,
`alphaTab.alphaSynth.player.*` and `alphaTab.alphaSynth.testHelpers`, and their imports resolve
with this package's tsconfig. The hand-written native hosts live in the platform packages:
`packages/csharp/src/AlphaTab/AlphaSynth/Platform` (`AlphaTab`),
`packages/csharp/src/AlphaTab.Windows/AlphaSynth/Platform` (NAudio, `AlphaTab.Windows`) and
`packages/kotlin/src/core/src/main/java/alphaTab/alphaSynth/platform` (JVM, `alphaTab-core`) and
`packages/kotlin/src/android/src/main/java/alphaTab/alphaSynth/platform/android` (`AudioTrack`,
Android library); their tests and the `TestData` partials are under `AlphaTab.Test/AlphaSynth` and
`packages/kotlin/src/core/src/test/java/alphaTab/alphaSynth`. The types of `src/core`
and `src/player` are `internal` there (`SourceRoot.internal`), and so are the native hosts, except
`SynthAudioSink` (consumer side only, in the `synth` namespace of alphaTab), which alphaTab's public
`ISynthAudioDevice` pulls from.

**Non-transpiled entry points:** `src/alphaSynth.worker*.ts` (Web Worker adapter for
`SynthWorkerHandler`) and `src/alphaSynth.worklet.ts` (AudioWorklet processor) use platform globals
(`self`, `queueMicrotask`, `setTimeout`, `AudioWorkletProcessor`) and are excluded from the
transpiler.

### Path-alias imports — ALWAYS FOLLOW
TypeScript paths in the root `tsconfig.base.json` are the single source of truth:
- `@coderline/alphasynth/*` → `packages/alphasynth/src/*`
- `src/*` and `test/*` are package-local for cross-folder reach inside `packages/alphasynth/`

**Hard rules, for the package's own code and for every consumer (alphaTab,
`packages/alphasynth-bench`):**
- **Deep imports only.** Import each type from its defining module:
  `import { Voice } from '@coderline/alphasynth/core/synthesis/Voice'`. The package has no root,
  `./core`, `./player` or `./webaudio` entry; besides `./*` it exports only the worker and worklet
  scripts (`./worker`, `./worker-sf2`, `./worklet`).
- **No barrels.** No `_barrel.ts`, `index.ts` or other re-export files in the package.
- **No relative imports** under `packages/alphasynth/src/` and `packages/alphasynth/test/`.

## Code conventions — ALWAYS FOLLOW
These apply to `src/core/`, `src/player/` and their tests under `test/core/` and `test/player/`.

- Classes, interfaces, numeric enums only. No `any`, no `unknown`, no non-nullable union types.
- Every class, interface, enum and type alias carries an explicit `@internal` TSDoc tag (transpiler
  requirement; the package has no public API, so `@public` is never used). The same applies to
  `src/webaudio`.
- Optional chaining (`?.`) and nullish coalescing (`??`) are OK.
- Closures/lambdas are OK with explicit types. Parameter types must be named types; anonymous
  object types in lambda parameters are rejected.
- Allowed types: Array<T>, Float32Array, Float64Array, Int16Array, Int32Array, Uint8Array,
  Uint32Array, DataView, Map<K,V>, Set<T>.
  - alphaTab's C#/Kotlin runtimes may lack some of these members (`Float64Array`, `DataView`
    getters beyond `getFloat32`/`getInt16`, typed-array `fill`/`set`/offset constructors); such gaps
    are closed in the runtimes (`packages/csharp`, `packages/kotlin`), not worked around here.
  - Default parameter values must be compile-time constants (`= 0`, `= null`); use `x?: T` and
    default in the body otherwise. Identifiers that are C# keywords (e.g. a field named `event`)
    break the emitted code.
- FORBIDDEN: `any`, `unknown`, non-nullable union types, `WeakMap`, `async`/`await` keywords,
  platform globals (`window`, `document`, `setTimeout`), decorators, string-keyed dynamic property
  access, destructuring `this` (`const { x } = this;`), anonymous object types
  (`Array<{ code: number }>` or `{ code: number }` in type positions), object literals satisfying
  non-`@record` interfaces (use named classes or add `@record`), spread operator (`...array`),
  `Partial<T>`, `Object.assign`, object destructuring (`const { x } = obj`), the `**` operator (use
  `MathTables` or `Math.pow` outside hot paths).
- `Promise<T>`-returning methods are allowed BUT must be marked `@async` in their TSDoc (transpiles
  to Kotlin `suspend fun` / C# `Task`-returning methods). Construct Promises explicitly via
  `new Promise<T>(...)` or `Promise.withResolvers()`; the `async`/`await` keywords remain forbidden,
  with one exception: a class method that implements an `@async` interface member (and the private
  helpers it awaits) is written `async`, because only `async` class methods transpile to Kotlin
  `suspend fun`; an `@async`-tagged class method becomes `Deferred<T>` and cannot override the
  interface's `suspend` member (transpiler fixture `annotations/async-tag`).
- FORBIDDEN in transpiled code: top-level functions and variables (use static class methods or
  static readonly fields instead), string literal union types (`'a' | 'b'` — use a numeric enum),
  numeric literal unions (`0 | 1` — use `number`), anonymous return types (`(): { x: number }` —
  define a named `@record` interface).
- **`@record` interfaces**: an interface annotated with `@record` in its TSDoc triggers special
  transpilation — object literals satisfying it are OK in both `src/` and `test/`. Use `@record` for
  plain data types that don't need methods. A `@record` interface becomes a class in C#/Kotlin, so
  no class may `implements` it; use a plain interface when classes implement it.
- **`@discriminated` union types**: discriminated unions annotated with
  `@discriminated <field> <prefix>` in TSDoc are supported by the transpiler. All variants are inline
  object shapes in a single type alias. The discriminant field value uses a dotted prefix (e.g.
  `cmd: 'alphasynth.play'`). See `SynthWorkerProtocol.ts` in this package or
  `packages/alphatab/src/platform/worker/AlphaTabWorkerProtocol.ts` for the pattern.
  **Consuming a discriminated union**: narrow with the discriminant in an `if`, do NOT cast to an
  anonymous shape. Forbidden: `(msg as { foo: T }).foo`. Use: `if (msg.cmd === 'alphasynth.X') { msg.foo }`.
  Fields shared by all variants are not available on the union type itself, and `.filter()` by
  discriminant does not narrow the element type; narrow each element with an `if`.
- **`@internal` on members**: a member tagged `@internal` lowers to `internal` visibility in
  C#/Kotlin. Use this when a `private` member must be reachable from tests — make it `public` and
  tag `@internal`. Tests MUST NOT reach into `private` members via
  `(obj as unknown as { _x: T })._x` or `obj['_x']`.
- `bigint` is OK but maps to heap-allocated `BigInteger` in C# and Kotlin — use only where large
  integer arithmetic is genuinely required, never in hot paths.
- Nullable unions (`T | null`, `T | undefined`) are OK for class/reference types. Avoid them on
  value types (`number`, `boolean`) in hot paths — C# wraps them in `Nullable<T>` and Kotlin boxes them.
- The engine is synchronous pull-based. DSP hot paths remain strictly sync; `@async`
  Promise-returning methods are reserved for control-plane APIs (e.g. `AudioExporter.render`,
  `SynthPlayer.createAudioExporter`).
- Zero allocations in render hot paths (synthesize, processBlock, updateParameters). Pre-allocate everything.
- Use numeric lookup tables (MathTables) instead of Math.pow/log in hot paths.

### Platform-mapped types in transpiled subfolders
`src/player/` uses these JavaScript APIs; the intended C#/Kotlin mapping is below. alphaTab's
transpiler and runtimes do not implement them; the web transport keeps them out of transpiled code
behind a sink interface:
- `SharedArrayBuffer` → shared heap (C#/Kotlin threads share memory natively)
- `Atomics.load()` / `Atomics.store()` → `Volatile.Read/Write` (C#) / `AtomicInteger.get/set` (Kotlin)
- `MessagePort` → `ManualResetEventSlim` (C#) / `LockSupport` (Kotlin)
- `ArrayBuffer`, `DataView`, typed arrays → platform equivalents

See `docs/reference/cross-platform-audio-threading.md` for the full mapping table.

### Web-only code (`src/webaudio`, worker/worklet entries, `packages/alphasynth-bench`)
Not transpiled. May use `async`/`await`, `Promise`, platform globals (`AudioContext`, `Worker`, …),
union types, closures with inferred types and any DOM/Web/Node API.

### Transpilation reference
When in doubt whether a TypeScript construct is transpilable, check `packages/alphatab/src` — if a
pattern is used there, it is safe.

## Test transpilation — ALWAYS FOLLOW
Tests under `test/core/` and `test/player/` are transpiled too. The transpiler maps `describe` →
class, `it` → test method.
- All transpiled code conventions apply to tests as well.
- Functions inside `describe` blocks are OK (become class methods). Class, interface and loop
  declarations directly inside `describe` are NOT supported; put helpers in top-level `@internal`
  classes and loops inside `it`.
- `beforeEach`, `beforeAll`, `afterAll` hooks are NOT supported; do setup inside each `it`.
  `it.skip`/`it.skipIf`/`describe.skipIf` are not recognised either.
- Template literals, `.map()`, `.filter()`, `.reduce()`, `.find()`, `.some()`, `.every()` are OK in tests.
- Object destructuring (`const { x } = fn()`) is NOT supported; assign the result and read fields.
- `for (const [k, v] of ...)` array destructuring in for-of is OK.
- Load fixtures through `test/test-helpers/TestData.ts` (`TestData.loadBytes` / `loadArrayBuffer`),
  never `node:fs` or `import.meta` — the C#/Kotlin halves live in `packages/csharp/src/AlphaTab.Test/AlphaSynth/TestHelpers/` and `packages/kotlin/src/core/src/test/java/alphaTab/alphaSynth/testHelpers/`.
- Promise chaining (`.then(onFulfilled)`, `.then(onFulfilled, onRejected)`, `Promise.resolve()`) and
  `it` callbacks that return a promise are supported; `async`/`await` stays forbidden.
- Reference: `packages/alphatab/test` — if a pattern is used there, it is safe.

### Test helper structure
Top-level functions and module-scope `const`/`let` are forbidden, but top-level **classes and
`@record` interfaces are OK**. For helpers shared across `describe` blocks in one file, declare a
top-level `class XyzTestHelpers { static foo(...) {} static readonly bar: T = ...; }`. For helpers
used by a single `describe`, nested functions inside that block are fine. Mock implementations of an
interface (e.g. `class MockOutput implements SynthWorkerOutput`) are top-level classes. All test files
share one C#/Kotlin namespace: top-level helper class names must be unique across test files, and a
`describe` name must not equal a namespace or type name (e.g. `Metronome`). Members of `@internal`
helper classes that expose runtime types (`Int16Array`, …) must be `@internal` as well, or C#
reports inconsistent accessibility.

### Regression checks
Plain greps for the most common FORBIDDEN constructs; run from the repo root before declaring a
transpilation-touching change done. A clean run does not prove transpilability, a dirty one
guarantees the opposite.
```
grep -rnE "^(export )?(function|const|let) "                packages/alphasynth/src/{core,player} packages/alphasynth/test/{core,player}   # top-level helpers (class-wrap them)
grep -rnE "\.\.\.[A-Za-z_(\[]"                                packages/alphasynth/src/{core,player} packages/alphasynth/test/{core,player}   # array spread, incl. call-site push(...x)
grep -rnE "(Array|Map|Set)<\{|as \{ |: \{ [a-zA-Z]+:"          packages/alphasynth/src/{core,player} packages/alphasynth/test/{core,player}   # anonymous object types
grep -rn  "as unknown as {"                                  packages/alphasynth/src/{core,player} packages/alphasynth/test/{core,player}   # private-access casts
grep -rn  "Object.assign("                                   packages/alphasynth/src/{core,player} packages/alphasynth/test/{core,player}
grep -rnE ": [0-9]+ \| [0-9]|: '[a-z]+' \| '"                packages/alphasynth/src/{core,player} packages/alphasynth/test/{core,player}   # literal unions
grep -rn  "from '\.\./\|from '\./"                           packages/alphasynth/src packages/alphasynth/test                                # relative imports
grep -rn  "@public"                                          packages/alphasynth/src                                                         # every type is @internal
```

## Commands
Run from the repo root.
- Type check: `npx tsc --noEmit -p packages/alphasynth` (bench: `-p packages/alphasynth-bench`), or `npm run typecheck`
- Test: `npm test -w packages/alphasynth -- --maxWorkers=2`
- Lint: `npm run lint -w packages/alphasynth`; format: `npx biome format --write packages/alphasynth`
- Bench: `npm run bench -w packages/alphasynth-bench -- --quick`, then
  `node packages/alphasynth-bench/check-budgets.mjs <result.json>`
- Build (worker and worklet bundles): `npm run build -w packages/alphasynth`

## Testing pitfalls — ALWAYS FOLLOW
- **The codebase is ESM/TypeScript.** You cannot `require()` package modules from Node one-liners;
  use a vitest test file (or `node --import tsx`) for anything that imports package modules.
- **Paths starting with `test/`** are interpreted as the bash `test` builtin in Git Bash. Use
  absolute paths or a `./test/` prefix.
- **Zombie tinypool workers.** Killing vitest (Ctrl+C, timeout) can leave its worker processes
  running at 100 % CPU. After an interrupted run, clean up (`pkill -f tinypool` on Linux; on
  Windows stop the `node` processes whose command line contains `tinypool`).
- **A hanging test blocks vitest's own timeouts** (a blocked event loop never fires `setTimeout`).
  Hard-kill from outside, e.g. `spawnSync('npx', ['vitest', 'run', 'test/file.test.ts'], { timeout: 30000, stdio: 'inherit', shell: true })`,
  and bisect by running each file individually.

## Reference docs
- `docs/ARCHITECTURE.md` — subsystem design, DSP pipeline, formulas and implementation decisions
- `docs/GM-GS-FEATURE-MATRIX.md` — GM/GS feature compliance matrix
- `docs/reference/formulas.md` — math formulas, lookup tables, unit conversions
- `docs/reference/sf2-binary.md` — RIFF structure, record sizes, bit layouts
- `docs/reference/generators.md` — all 61 generators, defaults, units
- `docs/reference/modulators.md` — default modulators, merge rules, curve types
- `docs/reference/cross-platform-audio-threading.md` — worker/ring buffer/audio output patterns for JS, C#, Kotlin

## Architecture doc maintenance — ALWAYS FOLLOW
When editing `src/core/` or `src/player/`, check whether `docs/ARCHITECTURE.md` needs updating. Update
it if the change affects any of:
- API surface alphaTab consumes (`ISynthesizer`, `SynthPlayer`, new/removed methods or properties)
- Channel model (channel count, indexing, port layout, metronome channel)
- Engine constants (`SynthConstants`)
- Synthesis pipeline (rendering loop, DSP blocks, voice lifecycle)
- Metronome, effects chain, or voice pool behaviour
- Player/worker architecture (ring buffer, message protocol, worker handler)

## Debugging spec-based code (SF2, Vorbis, MIDI) — ALWAYS FOLLOW
This package implements several binary specifications. Recurring pitfalls:

### Never analyze algorithms theoretically — test empirically
- Do NOT read IMDCT/FFT/Huffman code and reason about correctness in your head.
- Write a test with known input → expected output, run it, compare.
- For spec formulas: compute the expected value in a Node one-liner, compare against the code output.

### Verify against the spec, not against other implementations
- Read the relevant spec section FIRST. Implement what it says.
- Use reference decoders (NVorbis, ffmpeg, libvorbis) only to VERIFY output, never as a source to
  copy from. Licensing and copyright prohibit code copying.
- When the spec is ambiguous, check what the reference decoder does, but implement your own logic.

### Binary search for bugs, don't guess
- When output is wrong: dump intermediate values at each pipeline stage (parsed config, decoded
  scalars, spectrum, time-domain, windowed, overlap-added).
- Compare each stage against a reference decoder's output to find the FIRST point of divergence.

### JavaScript numeric pitfalls in binary/DSP code
- `1 << 32` is 1 (not 2^32) — JS bitwise ops work on signed 32-bit integers.
- `x >>> 32` is x (not 0) — shifts by 32 are no-ops.
- `(value << 16)` sign-extends if bit 15 is set — use `>>> 0` to force unsigned.
- Canonical Huffman codes assigned to entries with lengths > 24 bits can overflow the bit accumulator.
- When porting code that uses `uint` (C#) or unsigned types: audit every `<<`, `>>`, `&`, `|` for sign issues.

### 3-strike rule for fix attempts
- After each fix attempt, measure the concrete result (e.g. maxErr changed from X to Y).
- If 3 attempts don't show clear improvement (>50 % error reduction), STOP and report.
- If a hypothesis is disproven by data, abandon it immediately.

### Spec-compliance test methodology — ALWAYS FOLLOW
Applies to math tables, DSP formulas, curve implementations, the modulator pipeline and any numerical
constant derived from the SF2/MIDI/Vorbis specs.

- **Circular tests catch nothing.** A test that reads the expected value from the code under test
  passes even when the code is wrong.
- **Endpoint-only tests catch nothing.** Any monotonic curve hitting {0, max} at {0, 127} passes
  regardless of the shape between those bounds.
- **Expected values MUST come from an independent source**:
  1. Re-type the spec formula in the test body using different symbols than the implementation.
  2. Hard-code a 6+ digit numerical target derived from the spec or from FluidSynth source.
  3. Ideally both.
- **Always include intermediate inputs.** For a curve indexed 0..127, test at least 3 intermediate
  points (e.g. 32, 63, 95). For a modulator accepting 0..127, test at least one interior value.
- **Verify the test fails when the bug is re-introduced.** Temporarily revert the fix, run the test,
  confirm it fails.

```ts
// Useless:
expect(MathTables.concaveCurve[0]).toBe(0);
expect(MathTables.concaveCurve[127]).toBe(1);
expect(someFn(x)).toBe(MathTables.someTable[x]);            // circular

// Sound:
const spec = (i: number) => -(40/96) * Math.log10((127-i)/127);
expect(MathTables.concaveCurve[63]).toBeCloseTo(spec(63), 6);
expect(MathTables.concaveCurve[63]).toBeCloseTo(0.124008, 5); // hard-coded defence
expect(evaluateMod(cc=72)).toBeCloseTo(98.6, 0);              // intermediate CC
```

### Reference synth defaults
When comparing against reference synths, implementation-specific defaults silently invert volume comparisons:
- **SpessaSynth**: `audioToWav()` defaults to `normalizeAudio: true` (peak-normalises to full int16
  scale). Pass `{ normalizeAudio: false }`.
- **FluidSynth**: defaults `synth.gain = 0.2` (~14 dB below spec unity). Invoke with `-g 1.0`. In
  FluidSynth 2.x all `-option` args must come BEFORE positional SF2/MIDI files.

**Treat FluidSynth at `-g 1.0` as the primary SF2 spec reference.** SpessaSynth and FluidSynth
typically diverge 4–6 dB on the same input. The SF2 0.4 InitialAttenuation factor (EMU8000
behaviour) is applied by FluidSynth (`EMU_ATTENUATION_FACTOR`, `fluid_defsfont.c:33`), SpessaSynth
and this synth alike; TinySoundFont and alphaTab's previous synth apply the full generator value.
When a comparison is off by >15 dB, suspect a default-gain / normalisation / argument-order issue
first.

## Documentation standards
- Every class: TSDoc explaining its responsibility and role in the synthesis pipeline.
- Every public method: TSDoc with @param/@returns. Explain WHAT it does and WHY, not HOW.
- Every interface: TSDoc explaining the contract and who implements/consumes it.
- Generator/modulator/envelope logic: reference the SF2 spec section (e.g. "SF2 §8.1.3 generator
  34") and note non-obvious spec quirks (like the 0.4 attenuation factor).
- Private methods: document only if the logic is non-obvious or implements a specific spec behaviour.
- Do NOT document trivial getters/setters, loop variables, or self-explanatory one-liners.
- Do NOT repeat the method signature in prose.
- Keep comments factual and dense. One good sentence beats three vague ones.

### Comment style — timeless, present tense — ALWAYS FOLLOW
Comments describe what the code **is and does today**, not what it used to be or what a future
phase will do.

**Forbidden:**
- **Development-session references**: `Phase 6a`, `parity fix`, `(from phase8)`. Strip the marker;
  restate any surviving meaning in present tense.
- **Historical churn**: `previously done by X`, `formerly named Y`, `for now uses`, `currently uses`,
  `as of <date>`, `will be replaced`, `Before/After commit abc123`.
- **Placeholder reservations**: `Reserved for future use`, `In a future phase…`. A reservation that
  is load-bearing today is stated as the current contract; otherwise delete it.
- **References to external plans/PRs in code**: `See the plan`, `See PR #123`.

**Allowed and encouraged:**
- **Domain "phase" terminology** — `EnvelopePhase`, `GenerationPhase`, "LFO phase", "phase 0.25".
- **Spec citations** — `SF2 §8.1.3 gen 34`, `SF2 §7.10`, `MIDI 1.0 spec § …`.
- **Reference-implementation citations** — `FluidSynth fluid_voice.c:37`, `SpessaSynth volume_envelope.ts`.
- **Relative-time API contracts** — `A voice previously returned by acquireVoice`.

**TSDoc shape:**
- **Class TSDoc**: one short responsibility sentence, then 1–2 paragraphs covering collaborators,
  where the class sits in the pipeline and key invariants. Don't walk through the implementation.
- **Public method TSDoc**: 1–2 sentences, WHAT and WHY. `@param` only when name and type don't
  convey the meaning; `@returns` only when non-trivial. Note units (ms, samples, cents, timecents).
- **Inline `//` comments**: only when the WHY is non-obvious — a hidden constraint, a subtle
  invariant, a spec quirk, a workaround.
- **Properties on `@record` interfaces**: one sentence per field stating what it is and its units.

When unsure, **prefer deleting** a confused comment over rewording it.
