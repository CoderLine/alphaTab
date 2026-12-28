import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import type { RawSf2Data } from '@coderline/alphasynth/core/soundfont/Sf2Structs';

/** The nine `pdta` record lists, terminal records included, in alphaSynth's reader model. */
export type Hydra = Pick<
    RawSf2Data,
    | 'presetHeaders'
    | 'presetBags'
    | 'presetMods'
    | 'presetGens'
    | 'instHeaders'
    | 'instBags'
    | 'instMods'
    | 'instGens'
    | 'sampleHeaders'
>;

/** `INFO` list content (SF2 §5). */
export interface Sf2Info {
    versionMajor: number;
    versionMinor: number;
    /** `isng`, e.g. `EMU8000`. */
    engine: string;
    /** `INAM`. */
    name: string;
    /** `ICOP`. */
    copyright: string;
    /** `ICMT`. */
    comment: string;
    /** `ISFT`. */
    software: string;
    /** `IENG`, written when set. */
    engineers?: string;
    /** `ICRD`, written when set. */
    creationDate?: string;
}

export interface Sf2Image {
    info: Sf2Info;
    /** Complete `smpl` chunk payload (PCM pool, then Ogg streams for SF3). */
    smpl: Uint8Array;
    hydra: Hydra;
}

class ByteSink {
    private _buffer: Uint8Array = new Uint8Array(1 << 16);
    private _view: DataView = new DataView(this._buffer.buffer);
    length: number = 0;

    private _ensure(extra: number): void {
        if (this.length + extra <= this._buffer.length) {
            return;
        }
        let size = this._buffer.length * 2;
        while (size < this.length + extra) {
            size *= 2;
        }
        const next = new Uint8Array(size);
        next.set(this._buffer.subarray(0, this.length));
        this._buffer = next;
        this._view = new DataView(next.buffer);
    }

    u8(v: number): void {
        this._ensure(1);
        this._view.setUint8(this.length, v);
        this.length += 1;
    }

    u16(v: number): void {
        this._ensure(2);
        this._view.setUint16(this.length, v, true);
        this.length += 2;
    }

    i16(v: number): void {
        this._ensure(2);
        this._view.setInt16(this.length, v, true);
        this.length += 2;
    }

    u32(v: number): void {
        this._ensure(4);
        this._view.setUint32(this.length, v, true);
        this.length += 4;
    }

    i8(v: number): void {
        this._ensure(1);
        this._view.setInt8(this.length, v);
        this.length += 1;
    }

    bytes(b: Uint8Array): void {
        this._ensure(b.length);
        this._buffer.set(b, this.length);
        this.length += b.length;
    }

    fourCC(id: string): void {
        for (let i = 0; i < 4; i++) {
            this.u8(id.charCodeAt(i));
        }
    }

    /** Fixed-size, zero-filled ASCII field. */
    fixedString(s: string, size: number): void {
        for (let i = 0; i < size; i++) {
            this.u8(i < s.length ? s.charCodeAt(i) & 0x7f : 0);
        }
    }

    patchU32(offset: number, v: number): void {
        this._view.setUint32(offset, v, true);
    }

    result(): Uint8Array {
        return this._buffer.slice(0, this.length);
    }
}

/**
 * Serialises an SF2/SF3 image as `RIFF sfbk` (SF2 2.04 §4-§8). Strings in `INFO` are written zero
 * terminated and padded to an even length; hydra records are written exactly as given, so the caller
 * supplies terminal records and SF2-ordered generators.
 *
 * @throws Error when an INFO string exceeds its SF2 limit or contains non-ASCII characters.
 */
export function writeSf2(image: Sf2Image): Uint8Array {
    const sink = new ByteSink();
    sink.fourCC('RIFF');
    const riffSize = sink.length;
    sink.u32(0);
    sink.fourCC('sfbk');

    list(sink, 'INFO', () => {
        chunk(sink, 'ifil', () => {
            sink.u16(image.info.versionMajor);
            sink.u16(image.info.versionMinor);
        });
        zstr(sink, 'isng', image.info.engine, 256);
        zstr(sink, 'INAM', image.info.name, 256);
        if (image.info.creationDate !== undefined) {
            zstr(sink, 'ICRD', image.info.creationDate, 256);
        }
        if (image.info.engineers !== undefined) {
            zstr(sink, 'IENG', image.info.engineers, 256);
        }
        zstr(sink, 'ICOP', image.info.copyright, 256);
        zstr(sink, 'ICMT', image.info.comment, 65536);
        zstr(sink, 'ISFT', image.info.software, 256);
    });

    list(sink, 'sdta', () => {
        chunk(sink, 'smpl', () => sink.bytes(image.smpl));
    });

    const h = image.hydra;
    list(sink, 'pdta', () => {
        chunk(sink, 'phdr', () => {
            for (const p of h.presetHeaders) {
                sink.fixedString(p.name, 20);
                sink.u16(p.preset);
                sink.u16(p.bank);
                sink.u16(p.bagIndex);
                sink.u32(0);
                sink.u32(0);
                sink.u32(0);
            }
        });
        bags(sink, 'pbag', h.presetBags);
        mods(sink, 'pmod', h.presetMods);
        gens(sink, 'pgen', h.presetGens);
        chunk(sink, 'inst', () => {
            for (const i of h.instHeaders) {
                sink.fixedString(i.name, 20);
                sink.u16(i.bagIndex);
            }
        });
        bags(sink, 'ibag', h.instBags);
        mods(sink, 'imod', h.instMods);
        gens(sink, 'igen', h.instGens);
        chunk(sink, 'shdr', () => {
            for (const s of h.sampleHeaders) {
                sink.fixedString(s.name, 20);
                sink.u32(s.start);
                sink.u32(s.end);
                sink.u32(s.startLoop);
                sink.u32(s.endLoop);
                sink.u32(s.sampleRate);
                sink.u8(s.originalPitch);
                sink.i8(s.pitchCorrection);
                sink.u16(s.sampleLink);
                sink.u16(s.sampleType);
            }
        });
    });

    sink.patchU32(riffSize, sink.length - 8);
    return sink.result();
}

function chunk(sink: ByteSink, id: string, body: () => void): void {
    sink.fourCC(id);
    const sizeAt = sink.length;
    sink.u32(0);
    const start = sink.length;
    body();
    const size = sink.length - start;
    sink.patchU32(sizeAt, size);
    if ((size & 1) !== 0) {
        sink.u8(0);
    }
}

function list(sink: ByteSink, type: string, body: () => void): void {
    chunk(sink, 'LIST', () => {
        sink.fourCC(type);
        body();
    });
}

function zstr(sink: ByteSink, id: string, value: string, maxBytes: number): void {
    // biome-ignore lint/suspicious/noControlCharactersInRegex: INFO strings are 7-bit ASCII text with line breaks
    if (!/^[\x0a\x0d\x20-\x7e]*$/.test(value)) {
        throw new Error(`SF2 writer: ${id} must be ASCII`);
    }
    const size = (value.length + 2) & ~1;
    if (size > maxBytes) {
        throw new Error(`SF2 writer: ${id} is ${size} bytes, limit ${maxBytes}`);
    }
    chunk(sink, id, () => sink.fixedString(value, size));
}

function bags(sink: ByteSink, id: string, list: Hydra['presetBags']): void {
    chunk(sink, id, () => {
        for (const b of list) {
            sink.u16(b.genIndex);
            sink.u16(b.modIndex);
        }
    });
}

function mods(sink: ByteSink, id: string, list: Hydra['presetMods']): void {
    chunk(sink, id, () => {
        for (const m of list) {
            sink.u16(m.srcOper);
            sink.u16(m.destOper);
            sink.i16(m.amount);
            sink.u16(m.amtSrcOper);
            sink.u16(m.transOper);
        }
    });
}

function gens(sink: ByteSink, id: string, list: Hydra['presetGens']): void {
    chunk(sink, id, () => {
        for (const g of list) {
            sink.u16(g.oper);
            if (g.oper === GeneratorType.KeyRange || g.oper === GeneratorType.VelRange) {
                sink.u8(g.amountLo);
                sink.u8(g.amountHi);
            } else if (g.oper === GeneratorType.Instrument || g.oper === GeneratorType.SampleID) {
                sink.u16(g.amount);
            } else {
                sink.i16(g.amount);
            }
        }
    });
}
