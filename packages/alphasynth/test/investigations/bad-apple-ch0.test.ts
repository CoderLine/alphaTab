import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { WavWriter } from '@coderline/alphasynth/core/audio/WavWriter';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { MidiParser } from '@coderline/alphasynth/player/MidiParser';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiFile } from '@coderline/alphasynth/player/MidiTypes';
import { beforeAll, describe, expect, it } from 'vitest';

/** @record */
interface DecodedWav {
    left: Float32Array;
    right: Float32Array;
    sampleRate: number;
}

/** @record */
interface RawTrackEvent {
    tick: number;
    data: Array<number>;
}

/**
 * Bad Apple fixture locations. The files are not committed; each path can be overridden by an
 * environment variable, and the suite skips when the MIDI or SoundFont is missing.
 */
class BadAppleFixtures {
    static readonly midiPath: string =
        process.env.ALPHASYNTH_BAD_APPLE_MIDI ??
        resolve(__dirname, '../../../comparison/test-data/Bad Apple feat. nomico (s__msgs).mid');
    static readonly sf2Path: string =
        process.env.ALPHASYNTH_GENERALUSER_SF2 ??
        resolve(__dirname, '../../../comparison/test-data/GeneralUser-GS.sf2');
    /** Receives rendered WAV/MIDI excerpts; Step 4 also looks here for `spessa-ch0-excerpt.wav`. */
    static readonly outDir: string =
        process.env.ALPHASYNTH_INVESTIGATION_OUT ?? resolve(__dirname, '../../../../out/investigations/bad-apple-ch0');
    static readonly available: boolean = existsSync(BadAppleFixtures.midiPath) && existsSync(BadAppleFixtures.sf2Path);
}

/**
 * Diagnostic test for Bad Apple channel 0 audio difference vs SpessaSynth.
 *
 * Step 1: parse MIDI to identify ch0 bank/program/notes
 * Step 2: render an isolated single note as WAV
 * Step 3: generate a single-note MIDI file for SpessaSynth comparison
 */
describe.skipIf(!BadAppleFixtures.available)('Bad Apple channel 0 diagnostic', () => {
    const SampleRate = 44100;
    const MidiPath = BadAppleFixtures.midiPath;
    const Sf2Path = BadAppleFixtures.sf2Path;
    const OutDir = BadAppleFixtures.outDir;

    let midi: MidiFile;
    let sf2Buf: ArrayBuffer;

    // Channel 0 setup extracted from MIDI (filled by Step 1)
    let bankMSB: number = 0;
    let bankLSB: number = 0;
    let program: number = 0;
    let firstNoteKey: number = 60;
    let firstNoteVelocity: number = 100;
    let cc7: number = 100; // default volume
    let cc10: number = 64; // default pan
    let cc11: number = 127; // default expression

    beforeAll(() => {
        mkdirSync(OutDir, { recursive: true });

        const midiBuf = readFileSync(MidiPath);
        const midiAb = midiBuf.buffer.slice(midiBuf.byteOffset, midiBuf.byteOffset + midiBuf.byteLength) as ArrayBuffer;
        midi = MidiParser.parse(midiAb);

        const sf2Raw = readFileSync(Sf2Path);
        sf2Buf = sf2Raw.buffer.slice(sf2Raw.byteOffset, sf2Raw.byteOffset + sf2Raw.byteLength) as ArrayBuffer;
    });

    it('Step 1: dump ALL channel 0 events in first 10 seconds of ticks', () => {
        // At 480 tpb and 120 BPM (default), 10 seconds ≈ 9600 ticks
        // But we don't know the actual tempo yet, so use a generous tick window
        const MaxTick = 20000;
        let noteCount = 0;

        for (const ev of midi.events) {
            if (ev.ticks > MaxTick) {
                break;
            }
            if (ev.channel !== 0) {
                continue;
            }

            if (ev.type === 'controlChange') {
                console.log(`  tick=${ev.ticks} CC${ev.cc}=${ev.value}`);
                if (ev.cc === 0) {
                    bankMSB = ev.value;
                }
                if (ev.cc === 32) {
                    bankLSB = ev.value;
                }
                if (ev.cc === 7) {
                    cc7 = ev.value;
                }
                if (ev.cc === 10) {
                    cc10 = ev.value;
                }
                if (ev.cc === 11) {
                    cc11 = ev.value;
                }
            } else if (ev.type === 'programChange') {
                program = ev.program;
                console.log(`  tick=${ev.ticks} ProgramChange=${ev.program}`);
            } else if (ev.type === 'noteOn') {
                console.log(`  tick=${ev.ticks} NoteOn key=${ev.key} vel=${ev.velocity}`);
                if (noteCount === 0 && ev.velocity > 0) {
                    firstNoteKey = ev.key;
                    firstNoteVelocity = ev.velocity;
                }
                noteCount++;
            } else if (ev.type === 'noteOff') {
                console.log(`  tick=${ev.ticks} NoteOff key=${ev.key}`);
            } else if (ev.type === 'pitchBend') {
                console.log(`  tick=${ev.ticks} PitchBend=${ev.value}`);
            }
        }

        console.log('\n--- Summary ---');
        console.log(`Bank: MSB=${bankMSB} LSB=${bankLSB} → bank=${bankMSB * 128 + bankLSB}`);
        console.log(`Program: ${program}`);
        console.log(`First note: key=${firstNoteKey} velocity=${firstNoteVelocity}`);
        console.log(`CC7=${cc7} CC10=${cc10} CC11=${cc11}`);

        expect(noteCount).toBeGreaterThan(0);
    });

    it('Step 2: render channel-0-only excerpt through our synth as WAV', () => {
        // Use MidiSequencer to render the same excerpt through our synth.
        // Mute all channels except 0.
        const synth = new Synthesizer(SampleRate);
        synth.loadSoundBank(sf2Buf);
        synth.portCount = midi.portCount;
        synth.setTempo(midi.tempoMap[0].microsecondsPerBeat);
        const timeSig = midi.timeSigMap.length > 0 ? midi.timeSigMap[0] : null;
        synth.setTimeSignature(
            timeSig !== null ? timeSig.numerator : 4,
            timeSig !== null ? timeSig.denominatorPow : 2,
            24,
            8
        );

        // Mute all channels except 0
        for (let ch = 1; ch < midi.portCount * 16; ch++) {
            synth.setMute(ch, true);
        }

        const seq = new MidiSequencer();
        seq.load(midi, SampleRate);
        seq.play();

        // Render ~10 seconds
        const DurationSeconds = 10;
        const totalSamples = SampleRate * DurationSeconds;
        const left = new Float32Array(totalSamples);
        const right = new Float32Array(totalSamples);
        const blockSize = 1024;

        let pos = 0;
        while (pos < totalSamples) {
            seq.advance(synth, blockSize);
            const count = Math.min(blockSize, totalSamples - pos);
            const scratch = new Float32Array(count * 2);
            synth.synthesize(scratch);
            for (let i = 0; i < count; i++) {
                left[pos + i] = scratch[i * 2];
                right[pos + i] = scratch[i * 2 + 1];
            }
            pos += count;
        }

        const wav = new WavWriter().encode(left, right, SampleRate);
        const outPath = resolve(OutDir, 'our-ch0-excerpt.wav');
        writeFileSync(outPath, wav);
        console.log(`Wrote ${wav.length} bytes to ${outPath}`);

        // Verify non-silent
        let peak = 0;
        for (let i = 0; i < left.length; i++) {
            const v = Math.abs(left[i]);
            if (v > peak) {
                peak = v;
            }
        }
        console.log(`Peak amplitude: ${peak.toFixed(6)}`);
        expect(peak).toBeGreaterThan(0.001);
    });

    it('Step 3: generate channel-0-only MIDI excerpt for SpessaSynth', () => {
        // Extract the first ~5 seconds of channel 0 events from the original MIDI,
        // including tempo meta-events, and write a new SMF format 0 file.
        const ticksPerBeat = midi.ticksPerBeat;
        const MaxTick = 20000; // generous window

        const trackEvents: Array<Uint8Array> = [];
        let prevTick = 0;

        // Helper: variable-length quantity encoding
        function vlq(value: number): Array<number> {
            if (value < 0x80) {
                return [value];
            }
            const bytes: Array<number> = [];
            bytes.push(value & 0x7f);
            value >>= 7;
            while (value > 0) {
                bytes.push((value & 0x7f) | 0x80);
                value >>= 7;
            }
            bytes.reverse();
            return bytes;
        }

        function addEvent(absTick: number, data: Array<number>): void {
            const delta = absTick - prevTick;
            prevTick = absTick;
            const deltaBytes = vlq(delta);
            const buf = new Uint8Array(deltaBytes.length + data.length);
            for (let i = 0; i < deltaBytes.length; i++) {
                buf[i] = deltaBytes[i];
            }
            for (let i = 0; i < data.length; i++) {
                buf[deltaBytes.length + i] = data[i];
            }
            trackEvents.push(buf);
        }

        // Emit tempo events from the tempo map
        for (const t of midi.tempoMap) {
            if (t.ticks > MaxTick) {
                break;
            }
            const us = t.microsecondsPerBeat;
            addEvent(t.ticks, [0xff, 0x51, 0x03, (us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff]);
        }

        // Reset prevTick — we'll merge channel events after tempo events at tick 0
        // Actually, we need to interleave by tick. Let's collect all events first,
        // then sort and emit.
        // Re-do: collect raw (tick, data) pairs, sort, then emit.
        const rawEvents: Array<RawTrackEvent> = [];

        // Tempo meta-events
        for (const t of midi.tempoMap) {
            if (t.ticks > MaxTick) {
                break;
            }
            const us = t.microsecondsPerBeat;
            rawEvents.push({
                tick: t.ticks,
                data: [0xff, 0x51, 0x03, (us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff]
            });
        }

        // Time signature meta-events
        for (const ts of midi.timeSigMap) {
            if (ts.ticks > MaxTick) {
                break;
            }
            rawEvents.push({
                tick: ts.ticks,
                data: [0xff, 0x58, 0x04, ts.numerator, ts.denominatorPow, 24, 8]
            });
        }

        // Channel 0 events
        for (const ev of midi.events) {
            if (ev.ticks > MaxTick) {
                break;
            }
            if (ev.channel !== 0) {
                continue;
            }
            if (ev.type === 'controlChange') {
                rawEvents.push({ tick: ev.ticks, data: [0xb0, ev.cc, ev.value] });
            } else if (ev.type === 'programChange') {
                rawEvents.push({ tick: ev.ticks, data: [0xc0, ev.program] });
            } else if (ev.type === 'noteOn') {
                rawEvents.push({ tick: ev.ticks, data: [0x90, ev.key, ev.velocity] });
            } else if (ev.type === 'noteOff') {
                rawEvents.push({ tick: ev.ticks, data: [0x80, ev.key, 0] });
            } else if (ev.type === 'pitchBend') {
                rawEvents.push({ tick: ev.ticks, data: [0xe0, ev.value & 0x7f, (ev.value >> 7) & 0x7f] });
            }
        }

        // Sort by tick (stable — same-tick events keep insertion order)
        rawEvents.sort((a, b) => a.tick - b.tick);

        // Clear the trackEvents array and re-emit sorted
        trackEvents.length = 0;
        prevTick = 0;
        for (const re of rawEvents) {
            addEvent(re.tick, re.data);
        }

        // End of Track
        addEvent(prevTick + ticksPerBeat * 4, [0xff, 0x2f, 0x00]);

        // Compute track data length
        let trackLen = 0;
        for (const ev of trackEvents) {
            trackLen += ev.length;
        }

        // Assemble SMF
        const fileSize = 14 + 8 + trackLen;
        const file = new Uint8Array(fileSize);
        const view = new DataView(file.buffer);

        let offset = 0;
        // MThd
        file[offset++] = 0x4d;
        file[offset++] = 0x54;
        file[offset++] = 0x68;
        file[offset++] = 0x64;
        view.setUint32(offset, 6);
        offset += 4;
        view.setUint16(offset, 0);
        offset += 2; // format 0
        view.setUint16(offset, 1);
        offset += 2; // 1 track
        view.setUint16(offset, ticksPerBeat);
        offset += 2;

        // MTrk
        file[offset++] = 0x4d;
        file[offset++] = 0x54;
        file[offset++] = 0x72;
        file[offset++] = 0x6b;
        view.setUint32(offset, trackLen);
        offset += 4;

        for (const ev of trackEvents) {
            for (let i = 0; i < ev.length; i++) {
                file[offset++] = ev[i];
            }
        }

        const outPath = resolve(OutDir, 'ch0-excerpt.mid');
        writeFileSync(outPath, file);
        console.log(`Wrote ${file.length} bytes (${rawEvents.length} events) to ${outPath}`);
        console.log('Load this MIDI into SpessaSynth with GeneralUser-GS.sf2, export WAV');

        expect(file.length).toBeGreaterThan(14);
    });

    it('Step 5a: verify GS SysEx events are parsed', () => {
        let gmResetCount = 0;
        let gsResetCount = 0;
        let percModeCount = 0;
        let masterVolCount = 0;
        const percChannels: Array<number> = [];

        for (const ev of midi.events) {
            if (ev.type === 'gmReset') {
                gmResetCount++;
            } else if (ev.type === 'gsReset') {
                gsResetCount++;
            } else if (ev.type === 'percussionMode') {
                percModeCount++;
                percChannels.push(ev.channel);
                console.log(`  PercussionMode: ch=${ev.channel} mode=${ev.mode}`);
            } else if (ev.type === 'masterVolume') {
                masterVolCount++;
                console.log(`  MasterVolume: ${ev.volume}`);
            }
        }

        console.log(`\n--- SysEx Events Parsed ---`);
        console.log(`GM Reset: ${gmResetCount}`);
        console.log(`GS Reset: ${gsResetCount}`);
        console.log(`Percussion Mode Changes: ${percModeCount}`);
        console.log(`Master Volume: ${masterVolCount}`);
        console.log(`Percussion channels: [${percChannels.join(', ')}]`);

        // Bad Apple should have GS drum channel reassignment for channels 0 and 10
        expect(gsResetCount).toBeGreaterThan(0);
        expect(percModeCount).toBeGreaterThan(0);
    });

    it('Step 5b: dump channel 10 events and SysEx from raw MIDI', () => {
        // Re-read the raw MIDI to find SysEx messages (MidiParser skips them)
        const raw = readFileSync(MidiPath);
        const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
        const view = new DataView(buf);

        // Find MTrk chunks and scan for SysEx
        let offset = 14; // skip MThd (14 bytes)
        const sysexMessages: Array<string> = [];

        while (offset < buf.byteLength - 8) {
            const chunkId = String.fromCharCode(
                view.getUint8(offset),
                view.getUint8(offset + 1),
                view.getUint8(offset + 2),
                view.getUint8(offset + 3)
            );
            const chunkSize = view.getUint32(offset + 4);
            if (chunkId === 'MTrk') {
                const trackEnd = offset + 8 + chunkSize;
                let pos = offset + 8;
                let runningStatus = 0;
                while (pos < trackEnd) {
                    // Read delta time (variable length)
                    let delta = 0;
                    let b = view.getUint8(pos++);
                    while (b & 0x80) {
                        delta = (delta << 7) | (b & 0x7f);
                        b = view.getUint8(pos++);
                    }
                    delta = (delta << 7) | b;

                    const firstByte = view.getUint8(pos);

                    if (firstByte === 0xff) {
                        // Meta event
                        pos++;
                        pos++; // skip meta type byte
                        let len = 0;
                        b = view.getUint8(pos++);
                        while (b & 0x80) {
                            len = (len << 7) | (b & 0x7f);
                            b = view.getUint8(pos++);
                        }
                        len = (len << 7) | b;
                        pos += len;
                        runningStatus = 0;
                        continue;
                    }

                    if (firstByte === 0xf0 || firstByte === 0xf7) {
                        pos++;
                        let len = 0;
                        b = view.getUint8(pos++);
                        while (b & 0x80) {
                            len = (len << 7) | (b & 0x7f);
                            b = view.getUint8(pos++);
                        }
                        len = (len << 7) | b;

                        // Dump the SysEx bytes
                        const bytes: Array<string> = [firstByte.toString(16).padStart(2, '0')];
                        for (let i = 0; i < Math.min(len, 20); i++) {
                            bytes.push(
                                view
                                    .getUint8(pos + i)
                                    .toString(16)
                                    .padStart(2, '0')
                            );
                        }
                        sysexMessages.push(bytes.join(' '));
                        pos += len;
                        runningStatus = 0;
                        continue;
                    }

                    // Channel messages
                    let status: number;
                    if (firstByte & 0x80) {
                        status = firstByte;
                        pos++;
                    } else {
                        status = runningStatus;
                    }
                    runningStatus = status;

                    const msgType = status & 0xf0;
                    if (msgType === 0xc0 || msgType === 0xd0) {
                        pos += 1; // 1 data byte
                    } else {
                        pos += 2; // 2 data bytes
                    }
                }
            }
            offset += 8 + chunkSize;
        }

        console.log(`\n--- SysEx Messages (${sysexMessages.length} total) ---`);
        for (const msg of sysexMessages) {
            console.log(`  ${msg}`);
        }

        // Also dump channel 10 events from parsed MIDI
        console.log('\n--- Channel 10 events (first 30) ---');
        let count = 0;
        for (const ev of midi.events) {
            if (ev.channel !== 10) {
                continue;
            }
            if (count >= 30) {
                break;
            }
            if (ev.type === 'controlChange') {
                console.log(`  tick=${ev.ticks} CC${ev.cc}=${ev.value}`);
            } else if (ev.type === 'programChange') {
                console.log(`  tick=${ev.ticks} ProgramChange=${ev.program}`);
            } else if (ev.type === 'noteOn') {
                console.log(`  tick=${ev.ticks} NoteOn key=${ev.key} vel=${ev.velocity}`);
            } else if (ev.type === 'noteOff') {
                console.log(`  tick=${ev.ticks} NoteOff key=${ev.key}`);
            } else if (ev.type === 'pitchBend') {
                console.log(`  tick=${ev.ticks} PitchBend=${ev.value}`);
            }
            count++;
        }
    });

    it.skipIf(!existsSync(resolve(OutDir, 'spessa-ch0-excerpt.wav')))(
        'Step 4: compare our WAV vs SpessaSynth WAV',
        () => {
            const ourPath = resolve(OutDir, 'our-ch0-excerpt.wav');
            const spessaPath = resolve(OutDir, 'spessa-ch0-excerpt.wav');

            function decodeWav(path: string): DecodedWav {
                const raw = readFileSync(path);
                const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
                const view = new DataView(buf);

                const numChannels = view.getUint16(22, true);
                const sampleRate = view.getUint32(24, true);
                const bitsPerSample = view.getUint16(34, true);

                // Find data chunk
                let dataOffset = 12;
                while (dataOffset < buf.byteLength - 8) {
                    const chunkId = String.fromCharCode(
                        view.getUint8(dataOffset),
                        view.getUint8(dataOffset + 1),
                        view.getUint8(dataOffset + 2),
                        view.getUint8(dataOffset + 3)
                    );
                    const chunkSize = view.getUint32(dataOffset + 4, true);
                    if (chunkId === 'data') {
                        dataOffset += 8;
                        const numSamples = chunkSize / (bitsPerSample / 8) / numChannels;
                        const left = new Float32Array(numSamples);
                        const right = new Float32Array(numSamples);
                        let pos = dataOffset;
                        for (let i = 0; i < numSamples; i++) {
                            left[i] = view.getInt16(pos, true) / 32768;
                            pos += 2;
                            if (numChannels === 2) {
                                right[i] = view.getInt16(pos, true) / 32768;
                                pos += 2;
                            } else {
                                right[i] = left[i];
                            }
                        }
                        return { left, right, sampleRate };
                    }
                    dataOffset += 8 + chunkSize;
                }
                throw new Error('No data chunk found');
            }

            const ours = decodeWav(ourPath);
            const spessa = decodeWav(spessaPath);

            console.log(
                `Our WAV: ${ours.left.length} samples @ ${ours.sampleRate} Hz (${(ours.left.length / ours.sampleRate).toFixed(2)}s)`
            );
            console.log(
                `Spessa WAV: ${spessa.left.length} samples @ ${spessa.sampleRate} Hz (${(spessa.left.length / spessa.sampleRate).toFixed(2)}s)`
            );

            const compareLen = Math.min(ours.left.length, spessa.left.length);

            // --- Peak amplitude ---
            let ourPeak = 0;
            let spessaPeak = 0;
            for (let i = 0; i < compareLen; i++) {
                const ov = Math.abs(ours.left[i]);
                const sv = Math.abs(spessa.left[i]);
                if (ov > ourPeak) {
                    ourPeak = ov;
                }
                if (sv > spessaPeak) {
                    spessaPeak = sv;
                }
            }
            console.log(`\n--- Peak Amplitude ---`);
            console.log(`Ours: ${ourPeak.toFixed(6)}`);
            console.log(`Spessa: ${spessaPeak.toFixed(6)}`);
            console.log(`Ratio (ours/spessa): ${(ourPeak / spessaPeak).toFixed(3)}`);

            // --- RMS energy in 50ms windows ---
            const windowSize = Math.floor(ours.sampleRate * 0.05);
            const numWindows = Math.min(Math.floor(compareLen / windowSize), 200);
            console.log(`\n--- RMS Energy (50ms windows) ---`);
            console.log('Window | Time(s) | Ours_RMS | Spessa_RMS | Ratio');
            for (let w = 0; w < numWindows; w++) {
                const start = w * windowSize;
                let ourSum = 0;
                let spessaSum = 0;
                for (let i = start; i < start + windowSize; i++) {
                    ourSum += ours.left[i] * ours.left[i];
                    spessaSum += spessa.left[i] * spessa.left[i];
                }
                const ourRms = Math.sqrt(ourSum / windowSize);
                const spessaRms = Math.sqrt(spessaSum / windowSize);
                const ratio = spessaRms > 0.0001 ? ourRms / spessaRms : 0;
                const time = (start / ours.sampleRate).toFixed(3);
                if (ourRms > 0.001 || spessaRms > 0.001) {
                    console.log(
                        `  ${w.toString().padStart(3)} | ${time.padStart(7)} | ${ourRms.toFixed(5).padStart(8)} | ${spessaRms.toFixed(5).padStart(10)} | ${ratio.toFixed(3)}`
                    );
                }
            }

            // --- Onset detection ---
            function findOnset(buf: Float32Array, threshold: number): number {
                for (let i = 0; i < buf.length; i++) {
                    if (Math.abs(buf[i]) > threshold) {
                        return i;
                    }
                }
                return 0;
            }

            const ourOnset = findOnset(ours.left, 0.01);
            const spessaOnset = findOnset(spessa.left, 0.01);
            console.log(`\n--- Onset ---`);
            console.log(`Ours: sample ${ourOnset} (${(ourOnset / ours.sampleRate).toFixed(4)}s)`);
            console.log(`Spessa: sample ${spessaOnset} (${(spessaOnset / spessa.sampleRate).toFixed(4)}s)`);

            // --- Spectral content of first note (100ms after onset) ---
            const analysisLen = Math.floor(ours.sampleRate * 0.1);
            function dftEnergy(buf: Float32Array, startIdx: number, len: number, freqHz: number, sr: number): number {
                const omega = (2 * Math.PI * freqHz) / sr;
                let re = 0;
                let im = 0;
                for (let i = 0; i < len; i++) {
                    re += buf[startIdx + i] * Math.cos(omega * i);
                    im -= buf[startIdx + i] * Math.sin(omega * i);
                }
                return Math.sqrt(re * re + im * im) / len;
            }

            const freqs = [55, 110, 220, 440, 880, 1760, 3520, 7040];
            console.log(`\n--- Spectral Energy (100ms after onset) ---`);
            console.log('Freq(Hz) | Ours     | Spessa   | Ratio');
            for (const freq of freqs) {
                const ourE = dftEnergy(ours.left, ourOnset, analysisLen, freq, ours.sampleRate);
                const spessaE = dftEnergy(spessa.left, spessaOnset, analysisLen, freq, spessa.sampleRate);
                const ratio = spessaE > 0.00001 ? ourE / spessaE : 0;
                console.log(
                    `  ${freq.toString().padStart(5)} | ${ourE.toFixed(5).padStart(8)} | ${spessaE.toFixed(5).padStart(8)} | ${ratio.toFixed(3)}`
                );
            }

            expect(true).toBe(true);
        }
    );
});
