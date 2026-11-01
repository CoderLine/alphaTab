import { readFileSync } from 'node:fs';
import { ByteBuffer } from '@coderline/alphatab/io/ByteBuffer';
import { Hydra } from '@coderline/alphatab/synth/soundfont/Hydra';
import { TinySoundFont } from '@coderline/alphatab/synth/synthesis/TinySoundFont';
import { type Engine, runAnchor } from './driver';

const raw = readFileSync(new URL('../../../alphasynth/test-data/core/FluidR3Mono_GM.sf2', import.meta.url));
const hydra = new Hydra();
hydra.load(ByteBuffer.fromBuffer(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)));
const programs = new Set<number>([0, 48, 89]);
const perc = new Set<number>();
for (let k = 35; k <= 81; k++) {
    perc.add(k);
}
const out = new Float32Array(256);

runAnchor((): Engine => {
    const synth = new TinySoundFont(48000);
    synth.loadPresets(hydra, programs, perc, false);
    synth.channelSetPresetNumber(9, 0, true);
    return {
        programChange: (c, p) => synth.channelSetPresetNumber(c, p, c === 9),
        cc: (c, n, v) => synth.channelMidiControl(c, n, v),
        noteOn: (c, k, v) => synth.channelNoteOn(c, k, v / 127),
        noteOff: (c, k) => synth.channelNoteOff(c, k),
        render: () => {
            out.fill(0);
            synth.synthesize(out, 0, 64);
            synth.synthesize(out, 128, 64);
            return out;
        },
        voices: () => synth.activeVoiceCount
    };
}, 'alphatab-tsf');
