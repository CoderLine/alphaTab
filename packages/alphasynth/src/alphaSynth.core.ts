/**
 * Engine-only public entry. Re-exports the core synthesizer surface
 * (DSP, SF2/SF3 parsing, sound bank, voice synthesis) without the
 * player/worker/worklet plumbing.
 *
 * Consumed by alphaTab when integrating the synth into its own runtime.
 */

export * from '@coderline/alphasynth/core/_barrel';
