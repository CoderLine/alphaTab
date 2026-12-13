import type { PacketBitReader } from './VorbisBits';

/** Thrown when a packet contains a bit sequence that is no codeword of the codebook. */
export class InvalidCodewordError extends Error {
    constructor() {
        super('Vorbis: invalid codeword');
    }
}

const maxCodewordLength = 32;

/**
 * Assigns codewords per Vorbis I spec §3.2.1: entries in index order take the lowest-valued free
 * codeword of their length. Codes are returned as integers whose most significant of `length`
 * bits is read first. Returns null for an overpopulated length list.
 */
export function assignCodewords(lengths: Uint8Array): Float64Array | null {
    const codes = new Float64Array(lengths.length);
    const marker = new Float64Array(maxCodewordLength + 1);
    for (let i = 0; i < lengths.length; i++) {
        const length = lengths[i];
        if (length === 0) {
            continue;
        }
        let entry = marker[length];
        if (entry >= Math.pow(2, length)) {
            return null;
        }
        codes[i] = entry;
        for (let j = length; j > 0; j--) {
            if (marker[j] % 2 === 1) {
                marker[j] = j === 1 ? marker[1] + 1 : marker[j - 1] * 2;
                break;
            }
            marker[j]++;
        }
        for (let j = length + 1; j <= maxCodewordLength; j++) {
            if (Math.floor(marker[j] / 2) === entry) {
                entry = marker[j];
                marker[j] = marker[j - 1] * 2;
            } else {
                break;
            }
        }
    }
    return codes;
}

/** Sum of `2^-length` over used entries; exactly 1 for a complete prefix code. */
export function kraftSum(lengths: Uint8Array): number {
    let sum = 0;
    for (let i = 0; i < lengths.length; i++) {
        if (lengths[i] > 0) {
            sum += Math.pow(2, -lengths[i]);
        }
    }
    return sum;
}

/** Bit-serial prefix decoder for one codebook. */
export class CodewordDecoder {
    /** Child slots per node; > 0 is a node index, < 0 is `-(entry + 1)`, 0 is no codeword. */
    private readonly _tree: Int32Array;

    constructor(lengths: Uint8Array, codes: Float64Array) {
        let nodes = 1;
        const tree: number[] = [0, 0];
        for (let e = 0; e < lengths.length; e++) {
            const length = lengths[e];
            if (length === 0) {
                continue;
            }
            const code = codes[e];
            let node = 0;
            for (let b = length - 1; b >= 0; b--) {
                const bit = Math.floor(code / Math.pow(2, b)) % 2;
                const slot = node * 2 + bit;
                if (b === 0) {
                    tree[slot] = -(e + 1);
                } else {
                    let child = tree[slot];
                    if (child <= 0) {
                        child = nodes++;
                        tree.push(0, 0);
                        tree[slot] = child;
                    }
                    node = child;
                }
            }
        }
        this._tree = Int32Array.from(tree);
    }

    /** Reads one codeword; throws `EndOfPacketError` or {@link InvalidCodewordError}. */
    decode(reader: PacketBitReader): number {
        const tree = this._tree;
        let node = 0;
        while (true) {
            const next = tree[node * 2 + reader.readBit()];
            if (next < 0) {
                return -next - 1;
            }
            if (next === 0) {
                throw new InvalidCodewordError();
            }
            node = next;
        }
    }
}

/**
 * Optimal prefix-code lengths for the given symbol counts, limited to 32 bits. Entries with a zero
 * count get length 0. Requires at least two nonzero counts.
 */
export function huffmanLengths(counts: ArrayLike<number>): Uint8Array {
    const n = counts.length;
    const symbols: number[] = [];
    for (let i = 0; i < n; i++) {
        if (counts[i] > 0) {
            symbols.push(i);
        }
    }
    if (symbols.length < 2) {
        throw new Error('Huffman: needs at least two used symbols');
    }
    let weights = symbols.map(s => counts[s]);
    while (true) {
        const lengths = huffmanCodeLengths(weights);
        let maxLength = 0;
        for (const l of lengths) {
            maxLength = Math.max(maxLength, l);
        }
        if (maxLength <= maxCodewordLength) {
            const out = new Uint8Array(n);
            for (let i = 0; i < symbols.length; i++) {
                out[symbols[i]] = lengths[i];
            }
            return out;
        }
        weights = weights.map(w => Math.max(1, Math.floor(w / 2)));
    }
}

function huffmanCodeLengths(weights: number[]): number[] {
    const n = weights.length;
    const order = weights.map((_, i) => i).sort((a, b) => weights[a] - weights[b] || a - b);
    const nodeWeight = new Float64Array(2 * n - 1);
    const parent = new Int32Array(2 * n - 1);
    for (let i = 0; i < n; i++) {
        nodeWeight[i] = weights[order[i]];
    }
    let leaf = 0;
    let inner = n;
    let nextInner = n;
    const take = (): number => {
        if (leaf < n && (inner >= nextInner || nodeWeight[leaf] <= nodeWeight[inner])) {
            return leaf++;
        }
        return inner++;
    };
    for (let k = 0; k < n - 1; k++) {
        const a = take();
        const b = take();
        nodeWeight[nextInner] = nodeWeight[a] + nodeWeight[b];
        parent[a] = nextInner;
        parent[b] = nextInner;
        nextInner++;
    }
    const depth = new Int32Array(2 * n - 1);
    for (let i = 2 * n - 3; i >= 0; i--) {
        depth[i] = depth[parent[i]] + 1;
    }
    const lengths = new Array<number>(n);
    for (let i = 0; i < n; i++) {
        lengths[order[i]] = depth[i];
    }
    return lengths;
}

/** Reverses the low `length` bits of `code` so that a LSB-first writer emits the codeword in read order. */
export function reverseCode(code: number, length: number): number {
    let out = 0;
    let c = code;
    for (let i = 0; i < length; i++) {
        out = out * 2 + (c % 2);
        c = Math.floor(c / 2);
    }
    return out;
}
