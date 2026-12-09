/**
 * Umbrella public entry. Re-exports the full alphasynth surface:
 * core synthesis engine, MIDI player + worker handler, and the
 * Web Audio integration (engine + external-media bridge).
 *
 * Worker and AudioWorklet entry points are shipped as separate
 * subpath exports (`@coderline/alphasynth/worker`, `@coderline/alphasynth/worklet`)
 * because they need to be loaded by the platform, not imported.
 */

export * from '@coderline/alphasynth/core/_barrel';
export * from '@coderline/alphasynth/player/_barrel';
export * from '@coderline/alphasynth/webaudio/_barrel';
