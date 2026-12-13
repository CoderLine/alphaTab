import type { IOggVorbisDecodeJob } from '@coderline/alphasynth/core/audio/IOggVorbisDecodeJob';
import { OggReader } from '@coderline/alphasynth/core/audio/ogg/OggReader';
import { VorbisBitReader } from '@coderline/alphasynth/core/audio/ogg/VorbisBitReader';
import { VorbisCodebook, VorbisCodebookScratch } from '@coderline/alphasynth/core/audio/ogg/VorbisCodebook';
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
 * scratch buffers and the PCM output are allocated by the second phase, sized from the block
 * sizes and channel count of the stream, so audio steps allocate nothing.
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
    // Rising window slopes of half the short and half the long block size.
    private _shortRamp: Float32Array = new Float32Array(0);
    private _longRamp: Float32Array = new Float32Array(0);
    private _reader: VorbisBitReader = new VorbisBitReader(new Uint8Array(0));
    private _floorOut: Array<Float32Array> = [];
    private _residue: Array<Float32Array> = [];
    // IMDCT output of the channel being assembled.
    private _timeDomain: Float32Array = new Float32Array(0);
    // Per channel: the windowed right overlap of the previous packet, which the current packet adds.
    private _overlap: Array<Float32Array> = [];
    private _doNotDecode: Uint8Array = new Uint8Array(0);
    // Mute flags and residue vectors of the channels of the submap being decoded.
    private _subDnd: Uint8Array = new Uint8Array(0);
    private _subOut: Array<Float32Array> = [];
    private _pcm: Int16Array = new Int16Array(0);
    private _writeIdx: int32 = 0;
    private _firstPacket: boolean = true;
    // Length of the overlap in `_overlap`; 0 before the first packet.
    private _overlapLength: int32 = 0;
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
        const reader = this._reader;
        this._resetReader(ogg, 0);
        this._parseIdentificationHeader(reader, setup);
        // Comment header: only the packet type is verified.
        this._resetReader(ogg, 1);
        this._parseCommentHeader(reader);
        this._resetReader(ogg, 2);
        this._parseSetupHeader(reader, setup);

        const channels = setup.channels;
        const bs0: int32 = setup.blocksize0 | 0;
        const bs1: int32 = setup.blocksize1 | 0;
        const bs1h = bs1 >> 1;
        this._channels = channels;
        this._mdct0 = new VorbisMdct(bs0);
        this._mdct1 = new VorbisMdct(bs1);

        this._shortRamp = VorbisLookupTables.buildWindowRamp(bs0 >> 1);
        this._longRamp = bs1 === bs0 ? this._shortRamp : VorbisLookupTables.buildWindowRamp(bs1 >> 1);

        this._floorOut = [];
        this._residue = [];
        this._timeDomain = new Float32Array(bs1);
        this._overlap = [];
        this._subOut = [];
        this._doNotDecode = new Uint8Array(channels);
        this._subDnd = new Uint8Array(channels);
        for (let ch = 0; ch < channels; ch++) {
            this._floorOut.push(new Float32Array(bs1h));
            this._residue.push(new Float32Array(bs1h));
            this._overlap.push(new Float32Array(bs1h));
            this._subOut.push(this._residue[ch]);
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
        const bs0: int32 = setup.blocksize0 | 0;
        const bs1: int32 = setup.blocksize1 | 0;
        const floorOut = this._floorOut;
        const residue = this._residue;
        const doNotDecode = this._doNotDecode;
        const subDnd = this._subDnd;
        const subOut = this._subOut;

        const reader = this._reader;
        this._resetReader(ogg, pi);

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
        const n: int32 = blockFlag ? bs1 : bs0;
        const halfN: int32 = n >> 1;
        const mapping = setup.mappings[mode.mappingIndex];

        // Window-shape flags for long blocks (spec §4.3.1).
        let prevWinFlag = false;
        let nextWinFlag = false;
        if (blockFlag) {
            prevWinFlag = reader.readFlag();
            nextWinFlag = reader.readFlag();
        }

        // Decode floors for each channel.
        for (let ch = 0; ch < channels; ch++) {
            const submapIdx = mapping.mux[ch];
            const subflow = mapping.subflows[submapIdx];
            const floor = setup.floors[subflow.floorIndex];
            doNotDecode[ch] = floor.decode(reader, n, floorOut[ch]) ? 0 : 1;
        }

        // Decode residues per submap.
        const numSubmaps = mapping.subflows.length;
        for (let sub = 0; sub < numSubmaps; sub++) {
            let subChannels: int32 = 0;
            for (let ch = 0; ch < channels; ch++) {
                if (mapping.mux[ch] === sub) {
                    subDnd[subChannels] = doNotDecode[ch];
                    residue[ch].fill(0, 0, halfN);
                    subOut[subChannels] = residue[ch];
                    subChannels++;
                }
            }

            const residueDecoder = setup.residues[mapping.subflows[sub].residueIndex];
            residueDecoder.decode(reader, setup.codebooks, subChannels, n, subDnd, subOut);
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

        // Overlap geometry of this packet (spec §4.3.1): the samples [start, valid) are final once the
        // previous packet's overlap is added, [valid, total) overlap the next packet.
        const prevBlockSize: int32 = blockFlag && prevWinFlag ? bs1 : bs0;
        const nextBlockSize: int32 = blockFlag && nextWinFlag ? bs1 : bs0;
        const leftOverlapHalf: int32 = prevBlockSize >> 2;
        const rightOverlapHalf: int32 = nextBlockSize >> 2;
        const start: int32 = (n >> 2) - leftOverlapHalf;
        const valid: int32 = (n >> 2) * 3 - rightOverlapHalf;
        const total: int32 = (n >> 2) * 3 + rightOverlapHalf;
        // The window (spec §4.3.1) rises over [start, start + prevBlockSize / 2), is 1 up to `valid` and
        // falls over [valid, total).
        const leftRamp = prevBlockSize === bs1 ? this._longRamp : this._shortRamp;
        const rightRamp = nextBlockSize === bs1 ? this._longRamp : this._shortRamp;
        const mdct = (blockFlag ? this._mdct1 : this._mdct0) as VorbisMdct;
        const td = this._timeDomain;

        // Only the emitted channels are transformed: a channel's time signal never affects another one.
        const outChannels: int32 = this._outChannels | 0;
        for (let ch = 0; ch < outChannels; ch++) {
            if (doNotDecode[ch] !== 0) {
                // A silent spectrum transforms to zeros.
                td.fill(0, start, total);
            } else {
                // Floor × residue = spectrum, in place.
                const fl = floorOut[ch];
                const spectrum = residue[ch];
                for (let i = 0; i < halfN; i++) {
                    spectrum[i] = fl[i] * spectrum[i];
                }
                mdct.imdct(spectrum, td);
            }
            this._assemble(ch, td, leftRamp, rightRamp, start, valid, total);
        }

        if (!this._firstPacket && valid > start) {
            const end: int32 = this._writeIdx + (valid - start) * outChannels;
            const pcmLength: int32 = this._pcm.length;
            this._writeIdx = end < pcmLength ? end : pcmLength;
        }
        this._overlapLength = total - valid;
        this._firstPacket = false;
    }

    /**
     * Windows the IMDCT output `td` of channel `ch`, adds the overlap of the previous packet, emits
     * the samples [start, valid) as PCM (except for the first packet) and keeps [valid, total) as
     * the overlap for the next packet. The window rises along `leftRamp` from `start`, is 1 after it
     * and falls along `rightRamp`, reversed, over [valid, total).
     */
    private _assemble(
        ch: int32,
        td: Float32Array,
        leftRamp: Float32Array,
        rightRamp: Float32Array,
        start: int32,
        valid: int32,
        total: int32
    ): void {
        const overlap = this._overlap[ch];
        // Index in `td` up to which the previous overlap is added.
        const overlapEnd: int32 = start + this._overlapLength;

        if (!this._firstPacket) {
            const pcm = this._pcm;
            const pcmLength: int32 = pcm.length;
            const stride: int32 = this._outChannels | 0;
            const first: int32 = this._writeIdx + ch;
            // Samples past the end of the PCM buffer (the granule position) are dropped.
            const room: int32 = pcmLength > first ? ((pcmLength - first + stride - 1) / stride) | 0 : 0;
            const end: int32 = valid - start < room ? valid : start + room;
            const addEnd: int32 = overlapEnd < end ? overlapEnd : end;
            const rampEnd: int32 = start + leftRamp.length;
            let w: int32 = first;
            for (let i = start; i < end; i++) {
                let v: number = td[i];
                if (i < rampEnd) {
                    v = Math.fround(v * leftRamp[i - start]);
                }
                if (i < addEnd) {
                    v = Math.fround(v + overlap[i - start]);
                }
                let s: int32 = (v * 32767.0 + 0.5) | 0;
                if (s > 32767) {
                    s = 32767;
                } else if (s < -32768) {
                    s = -32768;
                }
                pcm[w] = s;
                w += stride;
            }
        }

        // The writes to `overlap` trail its reads (valid > start), so it is updated in place.
        const rampLast: int32 = total - 1;
        for (let i = valid; i < total; i++) {
            let v = Math.fround(td[i] * rightRamp[rampLast - i]);
            if (i < overlapEnd) {
                v = Math.fround(v + overlap[i - start]);
            }
            overlap[i - valid] = v;
        }
    }

    private _resetReader(ogg: OggReader, packet: number): void {
        this._reader.reset(ogg.packetBytes(packet), ogg.packetOffset(packet), ogg.packetLength(packet));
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
        const scratch = new VorbisCodebookScratch();
        for (let i = 0; i < codebookCount; i++) {
            const cb = new VorbisCodebook();
            cb.parse(reader, scratch);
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
            floor.parse(reader, setup.codebooks);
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
            res.parse(reader, residueType, setup.codebooks, setup.blocksize1, setup.channels);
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
