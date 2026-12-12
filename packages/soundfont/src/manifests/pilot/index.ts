import type { BankManifest, ManifestPart } from 'src/manifest/Model';
import { BassPart } from 'src/manifests/pilot/Bass';
import { FlutePart } from 'src/manifests/pilot/Flute';
import { Lead2Sawtooth } from 'src/manifests/pilot/Lead2Sawtooth';
import { Pad2Warm } from 'src/manifests/pilot/Pad2Warm';
import { PianoPart } from 'src/manifests/pilot/Piano';

/** The pilot programs, one manifest part per program file. */
export const PilotParts: Array<ManifestPart> = [PianoPart, BassPart, FlutePart, Lead2Sawtooth, Pad2Warm];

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
