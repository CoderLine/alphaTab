import type { IOggVorbisDecodeJob } from '@coderline/alphasynth/core/audio/IOggVorbisDecodeJob';
import { OggReader } from '@coderline/alphasynth/core/audio/ogg/OggReader';
import { VorbisBitReader } from '@coderline/alphasynth/core/audio/ogg/VorbisBitReader';
import { VorbisCodebook } from '@coderline/alphasynth/core/audio/ogg/VorbisCodebook';
import { VorbisFloor1 } from '@coderline/alphasynth/core/audio/ogg/VorbisFloor1';
import { VorbisLookupTables } from '@coderline/alphasynth/core/audio/ogg/VorbisLookupTables';
import { VorbisMdct } from '@coderline/alphasynth/core/audio/ogg/VorbisMdct';
import { VorbisResidue } from '@coderline/alphasynth/core/audio/ogg/VorbisResidue';
import {
    VorbisMapping,
    VorbisMappingSubflow,
    VorbisMode,
    VorbisSetup
} from '@coderline/alphasynth/core/audio/ogg/VorbisSetup';

/**
 * Resumable decode of one OGG/Vorbis stream (Vorbis I spec §4.3).
 *
 * Work runs in three phases: OGG demultiplexing, header parsing with buffer allocation, and
 * audio packets (IMDCT overlap-add pipeline). The first two are indivisible and cost
 * {@link ContainerCost} and {@link SetupCost} units; each audio packet costs one unit. All
 * scratch buffers and the PCM output are allocated by the second phase, so audio steps
 * allocate nothing beyond the per-packet residue bookkeeping.
 *
 * @internal
 */
export class VorbisDecodeJob implements IOggVorbisDecodeJob {
    /** Work units charged for OGG page parsing and CRC verification. */
    static readonly ContainerCost: number = 4;
    /** Work units charged for header parsing and buffer allocation. */
    static readonly SetupCost: number = 4;

    private readonly _data: Uint8Array;
    private readonly _allChannels: boolean;
    private _phase: number = 0;
    private _ogg: OggReader | null = null;
    private _setup: VorbisSetup = new VorbisSetup();
    private _channels: number = 0;
    private _outChannels: number = 1;
    private _mdct0: VorbisMdct | null = null;
    private _mdct1: VorbisMdct | null = null;
    private _shortWindow: Float32Array = new Float32Array(0);
    private _longWindows: Array<Float32Array> = [];
    private _floorOut: Array<Float32Array | null> = [];
    private _residue: Array<Float32Array> = [];
    private _spectrum: Array<Float32Array> = [];
    private _timeDomain: Array<Float32Array> = [];
    // Full windowed IMDCT output of the previous packet.
    private _prevBuf: Array<Float32Array> = [];
    private _doNotDecode: Uint8Array = new Uint8Array(0);
    private _pcm: Int16Array = new Int16Array(0);
    private _writeIdx: number = 0;
    private _firstPacket: boolean = true;
    private _prevPacketStart: number = 0;
    private _prevPacketStop: number = 0;
    private _nextPacket: number = 3;
    private _result: Int16Array | null = null;

    /**
     * @param data Raw OGG/Vorbis bytes of one stream.
     * @param allChannels Whether {@link result} holds every channel of the stream, interleaved, instead
     * of the first channel only.
     */
    constructor(data: Uint8Array, allChannels: boolean = false) {
        this._data = data;
        this._allChannels = allChannels;
    }

    get isDone(): boolean {
        return this._result !== null;
    }

    get result(): Int16Array | null {
        return this._result;
    }

    /** The number of interleaved channels in {@link result}; known once the headers are parsed. */
    get channels(): number {
        return this._outChannels;
    }

    /** The sample rate of the stream in Hz; known once the headers are parsed. */
    get sampleRate(): number {
        return this._setup.sampleRate;
    }

    step(budget: number): number {
        if (this._result !== null) {
            return 0;
        }
        if (this._phase === 0) {
            this._parseContainer();
            this._phase = 1;
            return VorbisDecodeJob.ContainerCost;
        }
        if (this._phase === 1) {
            this._parseHeadersAndAllocate();
            this._phase = 2;
            return VorbisDecodeJob.SetupCost;
        }
        const ogg = this._ogg as OggReader;
        let spent = 0;
        const limit = budget < 1 ? 1 : budget;
        while (spent < limit && this._nextPacket < ogg.packetCount) {
            this._decodePacket(ogg, this._nextPacket);
            this._nextPacket++;
            spent++;
        }
        if (this._nextPacket >= ogg.packetCount) {
            this._result = this._writeIdx < this._pcm.length ? this._pcm.subarray(0, this._writeIdx) : this._pcm;
        }
        return spent;
    }

    private _parseContainer(): void {
        const ogg = new OggReader(this._data);
        this._ogg = ogg;
        if (ogg.packetCount < 3) {
            throw new Error('Vorbis: bad header');
        }
    }

    private _parseHeadersAndAllocate(): void {
        const ogg = this._ogg as OggReader;
        const setup = this._setup;
        this._parseIdentificationHeader(new VorbisBitReader(ogg.getPacket(0)), setup);
        // Comment header: only the packet type is verified.
        this._parseCommentHeader(new VorbisBitReader(ogg.getPacket(1)));
        this._parseSetupHeader(new VorbisBitReader(ogg.getPacket(2)), setup);

        const channels = setup.channels;
        const bs0 = setup.blocksize0;
        const bs1 = setup.blocksize1;
        const bs1h = bs1 >> 1;
        this._channels = channels;
        this._mdct0 = new VorbisMdct(bs0);
        this._mdct1 = new VorbisMdct(bs1);

        // Short blocks: one symmetric window. Long blocks: four windows indexed by
        // (prevFlag ? 1 : 0) + (nextFlag ? 2 : 0).
        this._shortWindow = VorbisLookupTables.buildBlockWindow(bs0, bs0, bs0);
        this._longWindows = [
            VorbisLookupTables.buildBlockWindow(bs0, bs1, bs0),
            VorbisLookupTables.buildBlockWindow(bs1, bs1, bs0),
            VorbisLookupTables.buildBlockWindow(bs0, bs1, bs1),
            VorbisLookupTables.buildBlockWindow(bs1, bs1, bs1)
        ];

        this._floorOut = new Array<Float32Array | null>(channels);
        this._residue = [];
        this._spectrum = [];
        this._timeDomain = [];
        this._prevBuf = [];
        this._doNotDecode = new Uint8Array(channels);
        for (let ch = 0; ch < channels; ch++) {
            this._floorOut[ch] = null;
            this._residue.push(new Float32Array(bs1h));
            this._spectrum.push(new Float32Array(bs1h));
            this._timeDomain.push(new Float32Array(bs1));
            this._prevBuf.push(new Float32Array(bs1));
        }

        // SF3 samples are mono: unless all channels are requested, only channel 0 is emitted.
        const outChannels = this._allChannels ? channels : 1;
        this._outChannels = outChannels;
        const totalFrames = ogg.finalGranulePosition > 0 ? ogg.finalGranulePosition : 65536;
        this._pcm = new Int16Array(totalFrames * outChannels);
    }

    private _decodePacket(ogg: OggReader, pi: number): void {
        const setup = this._setup;
        const channels = this._channels;
        const bs0 = setup.blocksize0;
        const bs1 = setup.blocksize1;
        const floorOut = this._floorOut;
        const residue = this._residue;
        const spectrum = this._spectrum;
        const doNotDecode = this._doNotDecode;
        const shortWindow = this._shortWindow;
        const longWindows = this._longWindows;
        const mdct0 = this._mdct0 as VorbisMdct;
        const mdct1 = this._mdct1 as VorbisMdct;
        const result = this._pcm;
        const totalSamples = result.length;
        const outChannels = this._outChannels;
        const timeDomain = this._timeDomain;
        const prevBuf = this._prevBuf;

        const packet = ogg.getPacket(pi);
        const reader = new VorbisBitReader(packet);

        // Packet type must be 0 (audio). Non-zero = header, should not appear here.
        const ptype = reader.readBits(1);
        if (ptype !== 0) {
            return;
        }

        // Mode number.
        const modeCount = setup.modes.length;
        const modeIdx = reader.readBits(VorbisBitReader.ilog(modeCount - 1));
        if (modeIdx >= modeCount) {
            return;
        }

        const mode = setup.modes[modeIdx];
        const blockFlag = mode.blockFlag;
        const n = blockFlag ? bs1 : bs0;
        const halfN = n >> 1;
        const mapping = setup.mappings[mode.mappingIndex];

        // Window-shape flags for long blocks (spec §4.3.1).
        let prevWinFlag = false;
        let nextWinFlag = false;
        if (blockFlag) {
            prevWinFlag = reader.readFlag();
            nextWinFlag = reader.readFlag();
        }

        // Select the pre-computed block window (NVorbis Mode approach).
        const window = blockFlag ? longWindows[(prevWinFlag ? 1 : 0) + (nextWinFlag ? 2 : 0)] : shortWindow;

        // Overlap info (NVorbis Mode.CalcOverlap approach).
        const prevBlockSize = blockFlag && prevWinFlag ? bs1 : bs0;
        const nextBlockSize = blockFlag && nextWinFlag ? bs1 : bs0;
        const leftOverlapHalf = prevBlockSize >> 2;
        const rightOverlapHalf = nextBlockSize >> 2;
        const packetStartIndex = (n >> 2) - leftOverlapHalf;
        const packetValidLength = (n >> 2) * 3 + rightOverlapHalf - rightOverlapHalf * 2;
        const packetTotalLength = (n >> 2) * 3 + rightOverlapHalf;

        // Decode floors for each channel.
        for (let ch = 0; ch < channels; ch++) {
            const submapIdx = mapping.mux[ch];
            const subflow = mapping.subflows[submapIdx];
            const floor = setup.floors[subflow.floorIndex];
            floorOut[ch] = floor.decode(reader, n);
            doNotDecode[ch] = floorOut[ch] === null ? 1 : 0;
        }

        // Decode residues per submap.
        const numSubmaps = mapping.subflows.length;
        for (let sub = 0; sub < numSubmaps; sub++) {
            const subChannels: Array<number> = [];
            for (let ch = 0; ch < channels; ch++) {
                if (mapping.mux[ch] === sub) {
                    subChannels.push(ch);
                }
            }

            const subDnd = new Uint8Array(subChannels.length);
            const subOut: Array<Float32Array> = [];
            for (let i = 0; i < subChannels.length; i++) {
                const ch = subChannels[i];
                subDnd[i] = doNotDecode[ch];
                const r = residue[ch];
                for (let j = 0; j < halfN; j++) {
                    r[j] = 0;
                }
                subOut.push(residue[ch]);
            }

            const residueDecoder = setup.residues[mapping.subflows[sub].residueIndex];
            residueDecoder.decode(reader, setup.codebooks, subChannels.length, n, subDnd, subOut);
        }

        // Inverse channel coupling (spec §4.3.3).
        for (let step = mapping.couplingSteps - 1; step >= 0; step--) {
            const mCh = mapping.magnitude[step];
            const aCh = mapping.angle[step];
            const mVec = residue[mCh];
            const aVec = residue[aCh];
            for (let i = 0; i < halfN; i++) {
                const m = mVec[i];
                const a = aVec[i];
                if (m > 0) {
                    if (a > 0) {
                        mVec[i] = m;
                        aVec[i] = m - a;
                    } else {
                        aVec[i] = m;
                        mVec[i] = m + a;
                    }
                } else {
                    if (a > 0) {
                        mVec[i] = m;
                        aVec[i] = m + a;
                    } else {
                        aVec[i] = m;
                        mVec[i] = m - a;
                    }
                }
            }
        }

        // Dot product: floor × residue → spectrum.
        for (let ch = 0; ch < channels; ch++) {
            const fl = floorOut[ch];
            const res = residue[ch];
            const spec = spectrum[ch];
            if (fl === null) {
                for (let i = 0; i < halfN; i++) {
                    spec[i] = 0;
                }
            } else {
                for (let i = 0; i < halfN; i++) {
                    spec[i] = fl[i] * res[i];
                }
            }
        }

        // IMDCT + windowing + overlap-add (NVorbis Mode.Decode approach).
        const mdct = blockFlag ? mdct1 : mdct0;

        for (let ch = 0; ch < channels; ch++) {
            const td = timeDomain[ch];

            // Run IMDCT: N/2 spectrum → N time-domain samples.
            for (let i = 0; i < n; i++) {
                td[i] = 0;
            }
            mdct.imdct(spectrum[ch].subarray(0, halfN), td);

            // Apply the pre-computed full-block window to the entire output.
            for (let i = 0; i < n; i++) {
                td[i] *= window[i];
            }

            // Overlap-add: add previous block's tail into current block's head.
            if (this._prevPacketStop > 0) {
                let pi2 = this._prevPacketStart;
                let ni = packetStartIndex;
                while (pi2 < this._prevPacketStop) {
                    td[ni] += prevBuf[ch][pi2];
                    pi2++;
                    ni++;
                }
            }

            // Emit samples from the valid region of the current packet.
            if (!this._firstPacket && ch < outChannels) {
                let w = this._writeIdx + ch;
                for (let i = packetStartIndex; i < packetValidLength; i++) {
                    let s = (td[i] * 32767.0 + 0.5) | 0;
                    if (s > 32767) {
                        s = 32767;
                    } else if (s < -32768) {
                        s = -32768;
                    }
                    if (w < totalSamples) {
                        result[w] = s;
                    }
                    w += outChannels;
                }
            }
        }
        if (!this._firstPacket && packetValidLength > packetStartIndex) {
            const end = this._writeIdx + (packetValidLength - packetStartIndex) * outChannels;
            this._writeIdx = end < totalSamples ? end : totalSamples;
        }

        // Save current packet buffer for next packet's overlap-add.
        // Swap prevBuf ↔ timeDomain contents (avoid allocation).
        for (let ch = 0; ch < channels; ch++) {
            const tmp = prevBuf[ch];
            prevBuf[ch] = timeDomain[ch];
            timeDomain[ch] = tmp;
        }
        this._prevPacketStart = packetValidLength;
        this._prevPacketStop = packetTotalLength;
        this._firstPacket = false;
    }

    // -------------------------------------------------------------------------
    // Header parsers
    // -------------------------------------------------------------------------

    /** Parses the Vorbis identification header (spec §5.2.1). */
    private _parseIdentificationHeader(reader: VorbisBitReader, setup: VorbisSetup): void {
        this._checkHeaderType(reader, 1);

        const version = reader.readBits(32);
        if (version !== 0) {
            throw new Error('Vorbis: bad header');
        }

        setup.channels = reader.readBits(8);
        setup.sampleRate = reader.readBits(32);
        reader.readBits(32); // max bitrate (ignored)
        reader.readBits(32); // nominal bitrate (ignored)
        reader.readBits(32); // min bitrate (ignored)

        const bs0log = reader.readBits(4);
        const bs1log = reader.readBits(4);
        setup.blocksize0 = 1 << bs0log;
        setup.blocksize1 = 1 << bs1log;

        const framingBit = reader.readFlag();
        if (!framingBit) {
            throw new Error('Vorbis: bad header');
        }
    }

    /** Skips the Vorbis comment header (spec §5.2.2). */
    private _parseCommentHeader(reader: VorbisBitReader): void {
        this._checkHeaderType(reader, 3);
        // Comment data is not needed for audio decoding.
    }

    /** Parses the Vorbis setup header: codebooks, floors, residues, mappings, modes (spec §5.2.3). */
    private _parseSetupHeader(reader: VorbisBitReader, setup: VorbisSetup): void {
        this._checkHeaderType(reader, 5);

        // Codebooks.
        const codebookCount = reader.readBits(8) + 1;
        for (let i = 0; i < codebookCount; i++) {
            const cb = new VorbisCodebook();
            cb.parse(reader);
            setup.codebooks.push(cb);
        }

        // Time-domain transforms (vestigial — always type 0 per spec).
        const timeDomainCount = reader.readBits(6) + 1;
        for (let i = 0; i < timeDomainCount; i++) {
            const type = reader.readBits(16);
            if (type !== 0) {
                throw new Error('Vorbis: bad transform');
            }
        }

        // Floors.
        const floorCount = reader.readBits(6) + 1;
        for (let i = 0; i < floorCount; i++) {
            const floorType = reader.readBits(16);
            if (floorType !== 1) {
                throw new Error('Vorbis: bad floor');
            }
            const floor = new VorbisFloor1();
            floor.parse(reader, setup.codebooks, setup.blocksize1);
            setup.floors.push(floor);
        }

        // Residues.
        const residueCount = reader.readBits(6) + 1;
        for (let i = 0; i < residueCount; i++) {
            const residueType = reader.readBits(16);
            if (residueType > 2) {
                throw new Error('Vorbis: bad residue');
            }
            const res = new VorbisResidue();
            res.parse(reader, residueType);
            setup.residues.push(res);
        }

        // Mappings.
        const mappingCount = reader.readBits(6) + 1;
        for (let i = 0; i < mappingCount; i++) {
            const mapType = reader.readBits(16);
            if (mapType !== 0) {
                throw new Error('Vorbis: bad mapping');
            }
            const mapping = new VorbisMapping();

            const hasSubmaps = reader.readFlag();
            const numSubmaps = hasSubmaps ? reader.readBits(4) + 1 : 1;

            const hasCoupling = reader.readFlag();
            mapping.couplingSteps = hasCoupling ? reader.readBits(8) + 1 : 0;
            mapping.magnitude = new Int32Array(mapping.couplingSteps);
            mapping.angle = new Int32Array(mapping.couplingSteps);
            const couplingBits = VorbisBitReader.ilog(setup.channels - 1);
            for (let step = 0; step < mapping.couplingSteps; step++) {
                mapping.magnitude[step] = reader.readBits(couplingBits);
                mapping.angle[step] = reader.readBits(couplingBits);
            }

            const reserved = reader.readBits(2);
            if (reserved !== 0) {
                throw new Error('Vorbis: bad mapping');
            }

            mapping.mux = new Uint8Array(setup.channels);
            if (numSubmaps > 1) {
                for (let ch = 0; ch < setup.channels; ch++) {
                    mapping.mux[ch] = reader.readBits(4);
                }
            } else {
                mapping.mux.fill(0);
            }

            mapping.subflows = [];
            for (let s = 0; s < numSubmaps; s++) {
                reader.readBits(8); // unused time configuration placeholder
                const sub = new VorbisMappingSubflow();
                sub.floorIndex = reader.readBits(8);
                sub.residueIndex = reader.readBits(8);
                mapping.subflows.push(sub);
            }

            setup.mappings.push(mapping);
        }

        // Modes.
        const modeCount = reader.readBits(6) + 1;
        for (let i = 0; i < modeCount; i++) {
            const mode = new VorbisMode();
            mode.blockFlag = reader.readFlag();
            reader.readBits(16); // window type (always 0)
            reader.readBits(16); // transform type (always 0)
            mode.mappingIndex = reader.readBits(8);
            setup.modes.push(mode);
        }

        const framingBit = reader.readFlag();
        if (!framingBit) {
            throw new Error('Vorbis: bad header');
        }
    }

    /**
     * Verifies the Vorbis packet type byte and the 6-byte "vorbis" identifier
     * that begins every Vorbis header packet (spec §5.2).
     */
    private _checkHeaderType(reader: VorbisBitReader, expectedType: number): void {
        const ptype = reader.readBits(8);
        if (ptype !== expectedType) {
            throw new Error('Vorbis: bad header');
        }
        // "vorbis" ASCII signature: 0x76 0x6F 0x72 0x62 0x69 0x73.
        const sig = [
            reader.readBits(8),
            reader.readBits(8),
            reader.readBits(8),
            reader.readBits(8),
            reader.readBits(8),
            reader.readBits(8)
        ];
        if (
            sig[0] !== 0x76 ||
            sig[1] !== 0x6f ||
            sig[2] !== 0x72 ||
            sig[3] !== 0x62 ||
            sig[4] !== 0x69 ||
            sig[5] !== 0x73
        ) {
            throw new Error('Vorbis: bad header');
        }
    }
}
