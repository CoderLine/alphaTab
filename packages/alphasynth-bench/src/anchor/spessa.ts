import { readFileSync } from 'node:fs';
import { type MIDIController, SoundBankLoader, SpessaSynthProcessor } from 'spessasynth_core';
import { type Engine, runAnchor } from './driver';

const fx = process.env.FX === '1';
const raw = readFileSync(new URL('../../../alphasynth/test-data/core/FluidR3Mono_GM.sf2', import.meta.url));
const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
const synth = new SpessaSynthProcessor(48000, { enableEventSystem: false, enableEffects: fx });
synth.soundBankManager.addSoundBank(SoundBankLoader.fromArrayBuffer(ab), 'main');
await synth.processorInitialized;
synth.setMasterParameter('interpolationType', 0);
synth.setMasterParameter('voiceCap', 1024);
const L = new Float32Array(128);
const R = new Float32Array(128);
const both = new Float32Array(256);

runAnchor(
    (): Engine => {
        synth.stopAllChannels(true);
        synth.resetAllControllers();
        // drain voices killed by stopAllChannels(force)
        synth.process(L, R, 0, 128);
        return {
            programChange: (c, p) => synth.programChange(c, p),
            cc: (c, n, v) => synth.controllerChange(c, n as MIDIController, v),
            noteOn: (c, k, v) => synth.noteOn(c, k, v),
            noteOff: (c, k) => synth.noteOff(c, k),
            render: () => {
                L.fill(0);
                R.fill(0);
                synth.process(L, R, 0, 128);
                both.set(L, 0);
                both.set(R, 128);
                return both;
            },
            voices: () => {
                // per-channel counts are bumped at noteOn; the synth-level total only refreshes during render
                let n = 0;
                for (const c of synth.midiChannels) {
                    n += c.voiceCount;
                }
                return n;
            }
        };
    },
    `spessasynth${fx ? '-fx' : '-dry'}`
);
