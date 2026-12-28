/**
 * Standalone AudioWorklet entry: registers the transport consumer as
 * `alphasynth-processor`. Hosts with their own worklet module call
 * {@link SynthProcessor.register} with a name of their choice instead.
 */
import { SynthProcessor } from '@coderline/alphasynth/webaudio/SynthProcessor';

SynthProcessor.register(SynthProcessor.DefaultName);
