import type { BankManifest, ManifestPart } from 'src/manifest/Model';
import { BassPart } from 'src/manifests/pilot/Bass';
import { ChoirAahsPart } from 'src/manifests/pilot/ChoirAahs';
import { DistortionGuitarPart } from 'src/manifests/pilot/DistortionGuitar';
import { DrumsPart } from 'src/manifests/pilot/Drums';
import { ElectricGuitarCleanPart } from 'src/manifests/pilot/ElectricGuitarClean';
import { FlutePart } from 'src/manifests/pilot/Flute';
import { Lead2Sawtooth } from 'src/manifests/pilot/Lead2Sawtooth';
import { NylonGuitarPart } from 'src/manifests/pilot/NylonGuitar';
import { Pad2Warm } from 'src/manifests/pilot/Pad2Warm';
import { TimpaniPart, VibraphonePart } from 'src/manifests/pilot/Percussive';
import { PickedBassPart } from 'src/manifests/pilot/PickedBass';
import { PianoPart } from 'src/manifests/pilot/Piano';
import { SteelGuitarPart } from 'src/manifests/pilot/SteelGuitar';
import { StringsPart } from 'src/manifests/pilot/Strings';
import { VoiceOohsPart } from 'src/manifests/pilot/VoiceOohs';
import { ClarinetPart, FrenchHornPart, SopranoSaxPart } from 'src/manifests/pilot/Winds';

/** The pilot programs, one manifest part per program file. */
export const PilotParts: Array<ManifestPart> = [PianoPart, BassPart, FlutePart, Lead2Sawtooth, Pad2Warm, ElectricGuitarCleanPart, DistortionGuitarPart, DrumsPart, ChoirAahsPart, VoiceOohsPart, NylonGuitarPart, SteelGuitarPart, PickedBassPart, StringsPart, FrenchHornPart, ClarinetPart, SopranoSaxPart, VibraphonePart, TimpaniPart];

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
