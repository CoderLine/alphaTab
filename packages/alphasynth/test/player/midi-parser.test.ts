import { MidiParser } from '@coderline/alphasynth/player/MidiParser';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import { describe, expect, it } from 'vitest';

// ========================================================================
// SysEx parsing — tests MidiParser.parse() output
// ========================================================================

describe('MidiParser — SysEx parsing', () => {
    /** Builds a minimal SMF with one track containing the given raw track data bytes. */
    function buildMidi(trackData: Array<number>): ArrayBuffer {
        const trackLen = trackData.length;
        const fileSize = 14 + 8 + trackLen;
        const buf = new ArrayBuffer(fileSize);
        const view = new DataView(buf);
        const arr = new Uint8Array(buf);

        // MThd
        let o = 0;
        arr[o++] = 0x4d;
        arr[o++] = 0x54;
        arr[o++] = 0x68;
        arr[o++] = 0x64;
        view.setUint32(o, 6);
        o += 4;
        view.setUint16(o, 0);
        o += 2; // format 0
        view.setUint16(o, 1);
        o += 2; // 1 track
        view.setUint16(o, 480);
        o += 2; // 480 tpb

        // MTrk
        arr[o++] = 0x4d;
        arr[o++] = 0x54;
        arr[o++] = 0x72;
        arr[o++] = 0x6b;
        view.setUint32(o, trackLen);
        o += 4;

        for (let i = 0; i < trackLen; i++) {
            arr[o++] = trackData[i];
        }
        return buf;
    }

    it('parses GM System On SysEx', () => {
        // delta=0, F0, length=5, 7E 7F 09 01 F7, then end-of-track
        const data = [0x00, 0xf0, 0x05, 0x7e, 0x7f, 0x09, 0x01, 0xf7, 0x00, 0xff, 0x2f, 0x00];
        const midi = MidiParser.parse(buildMidi(data));
        const gmEvents = midi.events.filter((e: MidiEvent) => e.type === 'gmReset');
        expect(gmEvents.length).toBe(1);
    });

    it('parses GS Reset SysEx', () => {
        // F0 len=10: 41 10 42 12 40 00 7F 00 41 F7
        const data = [
            0x00, 0xf0, 0x0a, 0x41, 0x10, 0x42, 0x12, 0x40, 0x00, 0x7f, 0x00, 0x41, 0xf7, 0x00, 0xff, 0x2f, 0x00
        ];
        const midi = MidiParser.parse(buildMidi(data));
        const gsEvents = midi.events.filter((e: MidiEvent) => e.type === 'gsReset');
        expect(gsEvents.length).toBe(1);
    });

    it('parses GS percussion mode change with correct channel mapping', () => {
        // Set part 11 (addr1=0x1A, ch10 0-based) to drum mode (data=01)
        const data = [
            0x00, 0xf0, 0x0a, 0x41, 0x10, 0x42, 0x12, 0x40, 0x1a, 0x15, 0x01, 0x10, 0xf7, 0x00, 0xff, 0x2f, 0x00
        ];
        const midi = MidiParser.parse(buildMidi(data));
        const percEvents = midi.events.filter((e: MidiEvent) => e.type === 'percussionMode');
        expect(percEvents.length).toBe(1);
        if (percEvents[0].type === 'percussionMode') {
            expect(percEvents[0].channel).toBe(10);
            expect(percEvents[0].mode).toBe(1);
        }
    });

    it('GS part nibble 0x10 maps to channel 9 (0-based)', () => {
        const data = [
            0x00, 0xf0, 0x0a, 0x41, 0x10, 0x42, 0x12, 0x40, 0x10, 0x15, 0x01, 0x1a, 0xf7, 0x00, 0xff, 0x2f, 0x00
        ];
        const midi = MidiParser.parse(buildMidi(data));
        const percEvents = midi.events.filter((e: MidiEvent) => e.type === 'percussionMode');
        expect(percEvents.length).toBe(1);
        if (percEvents[0].type === 'percussionMode') {
            expect(percEvents[0].channel).toBe(9);
        }
    });

    it('GS part nibble 0x11 maps to channel 0 (0-based)', () => {
        const data = [
            0x00, 0xf0, 0x0a, 0x41, 0x10, 0x42, 0x12, 0x40, 0x11, 0x15, 0x00, 0x1a, 0xf7, 0x00, 0xff, 0x2f, 0x00
        ];
        const midi = MidiParser.parse(buildMidi(data));
        const percEvents = midi.events.filter((e: MidiEvent) => e.type === 'percussionMode');
        expect(percEvents.length).toBe(1);
        if (percEvents[0].type === 'percussionMode') {
            expect(percEvents[0].channel).toBe(0);
            expect(percEvents[0].mode).toBe(0);
        }
    });

    it('parses Master Volume SysEx', () => {
        const data = [0x00, 0xf0, 0x06, 0x7f, 0x7f, 0x04, 0x01, 0x00, 0x7f, 0x00, 0xff, 0x2f, 0x00];
        const midi = MidiParser.parse(buildMidi(data));
        const volEvents = midi.events.filter((e: MidiEvent) => e.type === 'masterVolume');
        expect(volEvents.length).toBe(1);
        if (volEvents[0].type === 'masterVolume') {
            expect(volEvents[0].volume).toBe(16256);
        }
    });

    it('parses channel pressure events', () => {
        const data = [0x00, 0xd0, 0x64, 0x00, 0xff, 0x2f, 0x00];
        const midi = MidiParser.parse(buildMidi(data));
        const cpEvents = midi.events.filter((e: MidiEvent) => e.type === 'channelPressure');
        expect(cpEvents.length).toBe(1);
        if (cpEvents[0].type === 'channelPressure') {
            expect(cpEvents[0].channel).toBe(0);
            expect(cpEvents[0].pressure).toBe(100);
        }
    });
});

describe('MidiParser.parse — GS SysEx', () => {
    /** Builds a minimal SMF buffer with a single SysEx event. */
    function buildSysExMidi(sysexPayload: Array<number>): ArrayBuffer {
        const header = [0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x01, 0x01, 0xe0];

        const trackData: Array<number> = [];
        trackData.push(0x00);
        trackData.push(0xf0);
        const payloadLen = sysexPayload.length;
        trackData.push(payloadLen & 0x7f);
        for (const b of sysexPayload) {
            trackData.push(b);
        }
        trackData.push(0x00, 0xff, 0x2f, 0x00);

        const trackLen = trackData.length;
        const track: Array<number> = [
            0x4d,
            0x54,
            0x72,
            0x6b,
            (trackLen >> 24) & 0xff,
            (trackLen >> 16) & 0xff,
            (trackLen >> 8) & 0xff,
            trackLen & 0xff
        ];
        for (let i = 0; i < trackData.length; i++) {
            track.push(trackData[i]);
        }

        const all: Array<number> = [];
        for (let i = 0; i < header.length; i++) {
            all.push(header[i]);
        }
        for (let i = 0; i < track.length; i++) {
            all.push(track[i]);
        }
        return new Uint8Array(all).buffer as ArrayBuffer;
    }

    it('parses GS Master Tuning SysEx (4 nibble format)', () => {
        const payload = [0x41, 0x10, 0x42, 0x12, 0x40, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x3c, 0xf7];
        const buf = buildSysExMidi(payload);
        const file = MidiParser.parse(buf);

        const tuningEvents = file.events.filter(e => e.type === 'masterTuning');
        expect(tuningEvents.length).toBe(1);
        if (tuningEvents[0].type === 'masterTuning') {
            expect(tuningEvents[0].cents).toBeCloseTo(0, 1);
        }
    });

    it('parses GS Master Key Shift SysEx', () => {
        const checksum = (128 - ((0x40 + 0x00 + 0x05 + 0x4c) & 0x7f)) & 0x7f;
        const payload = [0x41, 0x10, 0x42, 0x12, 0x40, 0x00, 0x05, 0x4c, checksum, 0xf7];
        const buf = buildSysExMidi(payload);
        const file = MidiParser.parse(buf);

        const shiftEvents = file.events.filter(e => e.type === 'masterKeyShift');
        expect(shiftEvents.length).toBe(1);
        if (shiftEvents[0].type === 'masterKeyShift') {
            expect(shiftEvents[0].semitones).toBe(12);
        }
    });

    it('parses negative GS Master Key Shift', () => {
        const checksum = (128 - ((0x40 + 0x00 + 0x05 + 0x34) & 0x7f)) & 0x7f;
        const payload = [0x41, 0x10, 0x42, 0x12, 0x40, 0x00, 0x05, 0x34, checksum, 0xf7];
        const buf = buildSysExMidi(payload);
        const file = MidiParser.parse(buf);

        const shiftEvents = file.events.filter(e => e.type === 'masterKeyShift');
        expect(shiftEvents.length).toBe(1);
        if (shiftEvents[0].type === 'masterKeyShift') {
            expect(shiftEvents[0].semitones).toBe(-12);
        }
    });

    it('parses GS Reverb Type SysEx', () => {
        const checksum = (128 - ((0x40 + 0x01 + 0x30 + 0x04) & 0x7f)) & 0x7f;
        const payload = [0x41, 0x10, 0x42, 0x12, 0x40, 0x01, 0x30, 0x04, checksum, 0xf7];
        const buf = buildSysExMidi(payload);
        const file = MidiParser.parse(buf);

        const reverbEvents = file.events.filter(e => e.type === 'reverbType');
        expect(reverbEvents.length).toBe(1);
        if (reverbEvents[0].type === 'reverbType') {
            expect(reverbEvents[0].reverbType).toBe(4);
        }
    });

    it('parses GS Chorus Type SysEx', () => {
        const checksum = (128 - ((0x40 + 0x01 + 0x38 + 0x05) & 0x7f)) & 0x7f;
        const payload = [0x41, 0x10, 0x42, 0x12, 0x40, 0x01, 0x38, 0x05, checksum, 0xf7];
        const buf = buildSysExMidi(payload);
        const file = MidiParser.parse(buf);

        const chorusEvents = file.events.filter(e => e.type === 'chorusType');
        expect(chorusEvents.length).toBe(1);
        if (chorusEvents[0].type === 'chorusType') {
            expect(chorusEvents[0].chorusType).toBe(5);
        }
    });
});
