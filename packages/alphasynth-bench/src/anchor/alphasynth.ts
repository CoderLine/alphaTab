import { LoadedBank } from '../node/scenes';
import { type Engine, runAnchor } from './driver';

const fx = process.env.FX === '1';
const bank = new LoadedBank(48000);
bank.ensurePolyPresets();
const synth = bank.synth;
const out = new Float32Array(256);

runAnchor(
    (): Engine => {
        synth.reset();
        synth.setReverbType(fx ? 4 : -1);
        synth.setChorusType(fx ? 0 : -1);
        return {
            programChange: (c, p) => synth.programChange(c, p),
            cc: (c, n, v) => synth.controlChange(c, n, v),
            noteOn: (c, k, v) => synth.noteOn(c, k, v),
            noteOff: (c, k) => synth.noteOff(c, k),
            render: () => {
                synth.synthesize(out);
                return out;
            },
            voices: () => synth.activeVoiceCount
        };
    },
    `alphasynth${fx ? '-fx' : '-dry'}`
);
