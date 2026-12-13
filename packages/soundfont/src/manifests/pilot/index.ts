import type { BankManifest, ManifestPart } from 'src/manifest/Model';
import { BassPart } from 'src/manifests/pilot/Bass';
import { ChoirAahsPart } from 'src/manifests/pilot/ChoirAahs';
import { DistortionGuitarPart } from 'src/manifests/pilot/DistortionGuitar';
import { DrumsPart } from 'src/manifests/pilot/Drums';
import { ElectricGuitarCleanPart } from 'src/manifests/pilot/ElectricGuitarClean';
import { FlutePart } from 'src/manifests/pilot/Flute';
import { Lead2Sawtooth } from 'src/manifests/pilot/Lead2Sawtooth';
import { NylonGuitarPart } from 'src/manifests/pilot/NylonGuitar';
import { NylonGuitarMetaPart } from 'src/manifests/pilot/NylonGuitarMeta';
import { OverdrivenGuitarPart } from 'src/manifests/pilot/OverdrivenGuitar';
import { Pad2Warm } from 'src/manifests/pilot/Pad2Warm';
import { TimpaniPart, VibraphonePart } from 'src/manifests/pilot/Percussive';
import { PickedBassPart } from 'src/manifests/pilot/PickedBass';
import { PianoPart } from 'src/manifests/pilot/Piano';
import { SteelGuitarPart } from 'src/manifests/pilot/SteelGuitar';
import { StringsPart } from 'src/manifests/pilot/Strings';
import { SynthStrings2 } from 'src/manifests/pilot/SynthStrings2';
import { VoiceOohsPart } from 'src/manifests/pilot/VoiceOohs';
import { ClarinetPart, FrenchHornPart, PiccoloPart, SopranoSaxPart } from 'src/manifests/pilot/Winds';

/** The pilot programs, one manifest part per program file. */
export const PilotParts: Array<ManifestPart> = [
    PianoPart,
    BassPart,
    FlutePart,
    Lead2Sawtooth,
    Pad2Warm,
    ElectricGuitarCleanPart,
    DistortionGuitarPart,
    DrumsPart,
    ChoirAahsPart,
    VoiceOohsPart,
    NylonGuitarPart,
    SteelGuitarPart,
    PickedBassPart,
    StringsPart,
    FrenchHornPart,
    ClarinetPart,
    PiccoloPart,
    SopranoSaxPart,
    VibraphonePart,
    TimpaniPart,
    OverdrivenGuitarPart,
    SynthStrings2
];

/** The pilot bank: every part of `PilotParts`. */
export const PilotManifest: BankManifest = {
    name: 'alphaTab GM pilot',
    comment: 'Pilot of the alphaTab General MIDI bank.',
    outputs: {
        small: { sampleRate: 22050, quality: 3 },
        medium: { sampleRate: 44100, quality: 6 }
    },
    parts: PilotParts
};

/** The Meta Open Sound nylon guitar alone, an alternative program 24 to stack over the pilot bank. */
export const NylonMetaManifest: BankManifest = {
    name: 'alphaTab GM pilot: Meta nylon guitar',
    comment: 'Alternative program 24 of the alphaTab General MIDI pilot.',
    outputs: PilotManifest.outputs,
    parts: [NylonGuitarMetaPart]
};
