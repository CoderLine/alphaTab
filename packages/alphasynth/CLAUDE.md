# Instructions for Claude / Claude Code in packages/alphasynth

Read [AGENTS.md](./AGENTS.md) in this folder and follow every rule in it; it covers
`packages/alphasynth` and `packages/alphasynth-bench`. The repository-wide rules in the root
[AGENTS.md](../../AGENTS.md) apply on top of it.

Non-negotiable highlights:

- **Transpiled code** (`src/core`, `src/player`, `test/core`, `test/player`) follows the strict
  OOP conventions: no `any`/`unknown`, no top-level functions or variables, no anonymous object
  types, no spread, no `async`/`await`, explicit `@internal` on every type.
- **No public API, no barrels.** Every type in `src/core`, `src/player` and `src/webaudio` is
  `@internal`; everyone (the package, alphaTab, the bench) uses deep `@coderline/alphasynth/...`
  imports, never relative ones inside the package.
- **Zero allocations in render hot paths.**
- **Spec-compliance tests take expected values from an independent source**, never from the code
  under test.
