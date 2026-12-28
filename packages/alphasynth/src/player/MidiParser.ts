import type { MidiEvent, MidiFile, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { TickSampleConverter } from '@coderline/alphasynth/player/TickSampleConverter';

/**
 * @record
 *
 * @internal
 */
interface TrackResult {
    events: MidiEvent[];
    tempoEvents: MidiTempoEvent[];
    timeSigEvents: MidiTimeSigEvent[];
    /** Port number from the Port Prefix meta-event (0xFF 0x21), or 0 if absent. */
    portNumber: number;
}

/**
 * @record
 *
 * @internal
 */
interface VarLenResult {
    value: number;
    newOffset: number;
}

/**
 * Parser for Standard MIDI Files (SMF) format 0 and 1.
 *
 * Converts the raw `ArrayBuffer` of a `.mid` file into a `MidiFile` structure
 * with all tracks merged and sorted by tick. The companion `toSerializedEvents`
 * method then bakes the tempo map into absolute sample positions for the
 * sequencer.
 *
 * @internal
 */
export class MidiParser {
    private static readonly _defaultTempo: number = 500_000;

    /**
     * Parses a Standard MIDI File buffer.
     *
     * @throws Error if the buffer is not a valid SMF, is format 2, or has an
     *   unexpected structure.
     */
    static parse(buffer: ArrayBuffer): MidiFile {
        const view = new DataView(buffer);
        let offset = 0;

        const magic = MidiParser._readUint32(view, offset);
        if (magic !== 0x4d546864) {
            throw new Error('Not a MIDI file (missing MThd header)');
        }
        offset += 4;

        const headerLen = MidiParser._readUint32(view, offset);
        offset += 4;
        if (headerLen < 6) {
            throw new Error('Invalid MIDI header length');
        }

        const format = view.getUint16(offset, false);
        offset += 2;
        if (format === 2) {
            throw new Error('MIDI format 2 is not supported');
        }

        const trackCount = view.getUint16(offset, false);
        offset += 2;

        const timeDivision = view.getUint16(offset, false);
        offset += 2;

        if (timeDivision & 0x8000) {
            throw new Error('SMPTE time code MIDI files are not supported');
        }
        const ticksPerBeat = timeDivision;

        offset += headerLen - 6;

        const allEvents: MidiEvent[] = [];
        const allTempos: MidiTempoEvent[] = [];
        const allTimeSigs: MidiTimeSigEvent[] = [];
        let maxPort = 0;

        for (let t = 0; t < trackCount; t++) {
            if (offset + 8 > view.byteLength) {
                break;
            }

            const chunkType = MidiParser._readUint32(view, offset);
            offset += 4;
            const chunkLen = MidiParser._readUint32(view, offset);
            offset += 4;

            if (chunkType !== 0x4d54726b) {
                offset += chunkLen;
                continue;
            }

            const result = MidiParser._parseTrack(view, offset, chunkLen);
            if (result.portNumber > maxPort) {
                maxPort = result.portNumber;
            }

            if (result.portNumber > 0) {
                const offset16 = result.portNumber * 16;
                for (const ev of result.events) {
                    ev.channel += offset16;
                }
            }

            for (const ev of result.events) {
                allEvents.push(ev);
            }
            for (const tempo of result.tempoEvents) {
                allTempos.push(tempo);
            }
            for (const timeSig of result.timeSigEvents) {
                allTimeSigs.push(timeSig);
            }
            offset += chunkLen;
        }

        allEvents.sort((a, b) => a.ticks - b.ticks);
        allTempos.sort((a, b) => a.ticks - b.ticks);
        allTimeSigs.sort((a, b) => a.ticks - b.ticks);

        if (allTempos.length === 0 || allTempos[0].ticks !== 0) {
            allTempos.unshift({ ticks: 0, microsecondsPerBeat: MidiParser._defaultTempo });
        }
        if (allTimeSigs.length === 0) {
            allTimeSigs.push({ ticks: 0, numerator: 4, denominatorPow: 2 });
        }

        const durationTicks = allEvents.length > 0 ? allEvents[allEvents.length - 1].ticks : 0;

        return {
            format: format,
            ticksPerBeat,
            tempoMap: allTempos,
            timeSigMap: allTimeSigs,
            events: allEvents,
            durationTicks,
            portCount: maxPort + 1
        };
    }

    private static _parseTrack(view: DataView, start: number, length: number): TrackResult {
        const events: MidiEvent[] = [];
        const tempoEvents: MidiTempoEvent[] = [];
        const timeSigEvents: MidiTimeSigEvent[] = [];
        let portNumber = 0;

        let offset = start;
        const end = start + length;
        let absoluteTick = 0;
        let runningStatus = 0;

        while (offset < end) {
            const vlResult = MidiParser._readVarLen(view, offset);
            offset = vlResult.newOffset;
            absoluteTick += vlResult.value;

            if (offset >= end) {
                break;
            }

            const firstByte = view.getUint8(offset);

            if (firstByte === 0xff) {
                offset++;
                const metaType = view.getUint8(offset++);
                const metaLenResult = MidiParser._readVarLen(view, offset);
                offset = metaLenResult.newOffset;
                const metaLen = metaLenResult.value;

                if (metaType === 0x51 && metaLen >= 3) {
                    const microSeconds =
                        (view.getUint8(offset) << 16) | (view.getUint8(offset + 1) << 8) | view.getUint8(offset + 2);
                    tempoEvents.push({
                        ticks: absoluteTick,
                        microsecondsPerBeat: TickSampleConverter.sanitizeMicrosecondsPerBeat(microSeconds)
                    });
                } else if (metaType === 0x58 && metaLen >= 4) {
                    const num = view.getUint8(offset);
                    const denPow = view.getUint8(offset + 1);
                    timeSigEvents.push({ ticks: absoluteTick, numerator: num, denominatorPow: denPow });
                } else if (metaType === 0x21 && metaLen >= 1) {
                    portNumber = view.getUint8(offset);
                } else if (metaType === 0x2f) {
                    break;
                }

                offset += metaLen;
                runningStatus = 0;
                continue;
            }

            if (firstByte === 0xf0 || firstByte === 0xf7) {
                offset++;
                const sysexResult = MidiParser._readVarLen(view, offset);
                const sysexLen = sysexResult.value;
                const sysexStart = sysexResult.newOffset;

                MidiParser._parseSysEx(view, sysexStart, sysexLen, absoluteTick, portNumber, events);

                offset = sysexStart + sysexLen;
                runningStatus = 0;
                continue;
            }

            let status: number;
            if (firstByte & 0x80) {
                status = firstByte;
                runningStatus = status;
                offset++;
            } else {
                status = runningStatus;
            }

            const type = (status >> 4) & 0x0f;
            const channel = status & 0x0f;

            switch (type) {
                case 0x8: {
                    const key = view.getUint8(offset++);
                    const vel = view.getUint8(offset++);
                    events.push({ ticks: absoluteTick, type: 'noteOff', channel, key });
                    void vel;
                    break;
                }
                case 0x9: {
                    const key = view.getUint8(offset++);
                    const vel = view.getUint8(offset++);
                    if (vel === 0) {
                        events.push({ ticks: absoluteTick, type: 'noteOff', channel, key });
                    } else {
                        events.push({ ticks: absoluteTick, type: 'noteOn', channel, key, velocity: vel });
                    }
                    break;
                }
                case 0xa:
                    offset += 2;
                    break;
                case 0xb: {
                    const cc = view.getUint8(offset++);
                    const val = view.getUint8(offset++);
                    events.push({ ticks: absoluteTick, type: 'controlChange', channel, cc, value: val });
                    break;
                }
                case 0xc: {
                    const program = view.getUint8(offset++);
                    events.push({ ticks: absoluteTick, type: 'programChange', channel, program });
                    break;
                }
                case 0xd: {
                    const pressure = view.getUint8(offset++);
                    events.push({ ticks: absoluteTick, type: 'channelPressure', channel, pressure });
                    break;
                }
                case 0xe: {
                    const lsb = view.getUint8(offset++);
                    const msb = view.getUint8(offset++);
                    const value = (msb << 7) | lsb;
                    events.push({ ticks: absoluteTick, type: 'pitchBend', channel, value });
                    break;
                }
                default:
                    offset = end;
                    break;
            }
        }

        return { events, tempoEvents, timeSigEvents, portNumber };
    }

    /**
     * Attempts to match a SysEx payload against known GM/GS patterns and
     * pushes typed events into the track event list. Unrecognized SysEx is
     * silently ignored.
     *
     * @param view       DataView over the raw MIDI file buffer.
     * @param start      Byte offset of the first SysEx data byte (after length).
     * @param len        Number of SysEx data bytes (including trailing F7).
     * @param ticks      Absolute tick position of this SysEx.
     * @param portNumber Port number from the most recent Port Prefix meta-event.
     * @param events     Target array to push matched events into.
     */
    private static _parseSysEx(
        view: DataView,
        start: number,
        len: number,
        ticks: number,
        portNumber: number,
        events: Array<MidiEvent>
    ): void {
        if (len < 2) {
            return;
        }

        const b0 = view.getUint8(start);
        const b1 = view.getUint8(start + 1);

        // GM System On: 7E 7F 09 01 F7 (5 bytes after F0)
        if (
            len >= 5 &&
            b0 === 0x7e &&
            b1 === 0x7f &&
            view.getUint8(start + 2) === 0x09 &&
            view.getUint8(start + 3) === 0x01
        ) {
            events.push({ ticks, type: 'gmReset', channel: 0 });
            return;
        }

        // Universal Real-Time Master Volume: 7F 7F 04 01 LL MM F7 (7 bytes after F0)
        if (
            len >= 6 &&
            b0 === 0x7f &&
            b1 === 0x7f &&
            view.getUint8(start + 2) === 0x04 &&
            view.getUint8(start + 3) === 0x01
        ) {
            const ll = view.getUint8(start + 4);
            const mm = view.getUint8(start + 5);
            const volume = (mm << 7) | ll;
            events.push({ ticks, type: 'masterVolume', channel: 0, volume });
            return;
        }

        // Roland GS SysEx: 41 10 42 12 <addr> <data> <checksum> F7
        // Minimum length: 41 10 42 12 AA BB CC DD CS F7 = 10 bytes after F0
        if (
            len >= 9 &&
            b0 === 0x41 &&
            b1 === 0x10 &&
            view.getUint8(start + 2) === 0x42 &&
            view.getUint8(start + 3) === 0x12
        ) {
            const addr0 = view.getUint8(start + 4);
            const addr1 = view.getUint8(start + 5);
            const addr2 = view.getUint8(start + 6);

            // GS Reset: address 40 00 7F, data 00
            if (addr0 === 0x40 && addr1 === 0x00 && addr2 === 0x7f) {
                events.push({ ticks, type: 'gsReset', channel: 0 });
                return;
            }

            // GS "Use for Rhythm Part": address 40 1X 15, data = mode
            if (addr0 === 0x40 && (addr1 & 0xf0) === 0x10 && addr2 === 0x15) {
                const partNibble = addr1 & 0x0f;
                // GS part mapping: 0x10→part 1 (ch 1, 0-based 0), 0x11→part 2 (ch 1),
                // ..., 0x19→part 10 (ch 9, 0-based 9), 0x1A→part 11 (ch 10), ..., 0x1F→part 16
                // But part 10 (nibble 0) is actually MIDI ch 10 (0-based 9).
                // The mapping is: nibble 0 → ch9, 1 → ch0, 2 → ch1, ..., 9 → ch8, A → ch10, ..., F → ch15
                let channel: number;
                if (partNibble === 0) {
                    channel = 9;
                } else if (partNibble <= 9) {
                    channel = partNibble - 1;
                } else {
                    channel = partNibble;
                }
                // Apply port offset
                channel += portNumber * 16;

                const mode = view.getUint8(start + 7);
                events.push({ ticks, type: 'percussionMode', channel, mode: mode > 0 ? 1 : 0 });
                return;
            }

            // GS Master Tune: address 40 00 00, 4 nibble data bytes
            // F0 41 10 42 12 40 00 00 n1 n2 n3 n4 [checksum] F7
            // The 4 nibbles form a value: (n1 << 12) | (n2 << 8) | (n3 << 4) | n4
            // Center = 0x400 (1024), range 0x018–0x7E8 maps to −100…+100 cents.
            if (len >= 13 && addr0 === 0x40 && addr1 === 0x00 && addr2 === 0x00) {
                const n1 = view.getUint8(start + 7) & 0x0f;
                const n2 = view.getUint8(start + 8) & 0x0f;
                const n3 = view.getUint8(start + 9) & 0x0f;
                const n4 = view.getUint8(start + 10) & 0x0f;
                const raw = (n1 << 12) | (n2 << 8) | (n3 << 4) | n4;
                // Center 0x400 = 1024. Range 24–2024 → −100…+100 cents.
                const cents = ((raw - 1024) / 1000.0) * 100.0;
                events.push({ ticks, type: 'masterTuning', channel: 0, cents });
                return;
            }

            // GS Master Key Shift: address 40 00 05, single data byte
            // Value offset by 0x40 (64): 64 = no shift, 40 = −24, 88 = +24.
            if (addr0 === 0x40 && addr1 === 0x00 && addr2 === 0x05) {
                const data = view.getUint8(start + 7);
                const semitones = data - 64;
                events.push({ ticks, type: 'masterKeyShift', channel: 0, semitones });
                return;
            }

            // GS Reverb Type: address 40 01 30, single data byte = type (0–7).
            if (addr0 === 0x40 && addr1 === 0x01 && addr2 === 0x30) {
                const reverbType = view.getUint8(start + 7);
                events.push({ ticks, type: 'reverbType', channel: 0, reverbType });
                return;
            }

            // GS Chorus Type: address 40 01 38, single data byte = type (0–7).
            if (addr0 === 0x40 && addr1 === 0x01 && addr2 === 0x38) {
                const chorusType = view.getUint8(start + 7);
                events.push({ ticks, type: 'chorusType', channel: 0, chorusType });
                return;
            }
        }
    }

    private static _readVarLen(view: DataView, offset: number): VarLenResult {
        let value = 0;
        let o = offset;
        for (let i = 0; i < 4; i++) {
            const b = view.getUint8(o++);
            value = (value << 7) | (b & 0x7f);
            if (!(b & 0x80)) {
                break;
            }
        }
        return { value, newOffset: o };
    }

    private static _readUint32(view: DataView, offset: number): number {
        return view.getUint32(offset, false);
    }
}
