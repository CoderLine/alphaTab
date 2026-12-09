import { VorbisBitReader } from '@coderline/alphasynth/core/audio/ogg/VorbisBitReader';
import type { VorbisCodebook } from '@coderline/alphasynth/core/audio/ogg/VorbisCodebook';
import { VorbisLookupTables } from '@coderline/alphasynth/core/audio/ogg/VorbisLookupTables';

/**
 * Vorbis floor type 1 decoder (Vorbis I spec §7.2).
 *
 * Floor type 1 encodes a piecewise-linear amplitude curve in the frequency domain.
 * The curve is defined by a set of X positions (fixed, read from the setup header)
 * and Y amplitude values decoded per audio packet. The Y values for non-endpoint
 * positions are encoded as delta values relative to linearly interpolated neighbours.
 *
 * The output is a Float32Array of length n/2 (same size as the residue vector)
 * containing linear amplitude multipliers ready to be dot-producted with the residue.
 * Returns null when the channel is muted (floor 0 flag).
 *
 * @internal
 */
export class VorbisFloor1 {
    // Setup header fields.
    private _partitions: number = 0;
    private _partitionClassList: Uint8Array = new Uint8Array(0);
    private _classDimensions: Uint8Array = new Uint8Array(0);
    private _classSubclasses: Uint8Array = new Uint8Array(0);
    private _classMasterbooks: Uint8Array = new Uint8Array(0);
    // Flat table: [class][subclass] → codebook index (-1 = unused).
    private _subclassBooks: Int32Array = new Int32Array(0);
    private _multiplier: number = 0;
    // Sorted unique X positions of floor points (includes 0 and n/2).
    private _xs: Int32Array = new Int32Array(0);
    // Per-point sorted index: _sortedOrder[i] gives the original _xs index at sorted position i.
    private _sortedOrder: Int32Array = new Int32Array(0);
    // Precomputed low/high neighbour indices for each floor point (indices 2..numPoints-1).
    // Avoids O(n) linear scans inside decode() — result is constant per setup.
    private _lowNeighborOf: Int32Array = new Int32Array(0);
    private _highNeighborOf: Int32Array = new Int32Array(0);

    // Reusable scratch buffers (sized to max N/2 after setup).
    private _finalY: Int32Array = new Int32Array(0);
    private _step2Flag: Uint8Array = new Uint8Array(0);
    private _floorOutput: Float32Array = new Float32Array(0);

    // Codebook references (owned by VorbisDecoder/VorbisSetup).
    private _codebooks: Array<VorbisCodebook> = [];

    /**
     * Parses this floor configuration from the setup header (spec §7.2.2).
     *
     * @param reader    Bit reader positioned at the start of this floor config.
     * @param codebooks Global codebook array from the setup header.
     * @param maxN      Maximum block size (blocksize1) — used to size scratch buffers.
     */
    parse(reader: VorbisBitReader, codebooks: Array<VorbisCodebook>, maxN: number): void {
        this._codebooks = codebooks;
        this._partitions = reader.readBits(5);
        this._partitionClassList = new Uint8Array(this._partitions);

        let maxClass = -1;
        for (let i = 0; i < this._partitions; i++) {
            this._partitionClassList[i] = reader.readBits(4);
            if (this._partitionClassList[i] > maxClass) {
                maxClass = this._partitionClassList[i];
            }
        }

        const numClasses = maxClass + 1;
        this._classDimensions = new Uint8Array(numClasses);
        this._classSubclasses = new Uint8Array(numClasses);
        this._classMasterbooks = new Uint8Array(numClasses);
        // Up to 8 subclasses per class.
        this._subclassBooks = new Int32Array(numClasses * 8).fill(-1);

        for (let c = 0; c < numClasses; c++) {
            this._classDimensions[c] = reader.readBits(3) + 1;
            this._classSubclasses[c] = reader.readBits(2);
            if (this._classSubclasses[c] > 0) {
                this._classMasterbooks[c] = reader.readBits(8);
            }
            const numSub = 1 << this._classSubclasses[c];
            for (let s = 0; s < numSub; s++) {
                const bookIdx = reader.readBits(8) - 1; // -1 = unused
                this._subclassBooks[c * 8 + s] = bookIdx;
            }
        }

        this._multiplier = reader.readBits(2) + 1;
        const rangeBits = reader.readBits(4);

        // Count total floor points: 2 implicit endpoints + partition dimensions.
        let numPoints = 2;
        for (let i = 0; i < this._partitions; i++) {
            numPoints += this._classDimensions[this._partitionClassList[i]];
        }

        const xs = new Int32Array(numPoints);
        xs[0] = 0;
        xs[1] = 1 << rangeBits;
        let xIdx = 2;
        for (let i = 0; i < this._partitions; i++) {
            const cls = this._partitionClassList[i];
            const dim = this._classDimensions[cls];
            for (let d = 0; d < dim; d++) {
                xs[xIdx++] = reader.readBits(rangeBits);
            }
        }
        this._xs = xs;

        // Build sort order (sort _xs ascending, keep track of original indices).
        this._sortedOrder = this._buildSortOrder(xs);

        // Precompute low/high neighbour for each floor point (indices 0 and 1 are the two
        // endpoints; their neighbours are never read, so we leave them at 0).
        this._lowNeighborOf = new Int32Array(numPoints);
        this._highNeighborOf = new Int32Array(numPoints);
        for (let i = 2; i < numPoints; i++) {
            let lo = 0;
            for (let j = 1; j < i; j++) {
                if (xs[j] < xs[i] && xs[j] > xs[lo]) {
                    lo = j;
                }
            }
            this._lowNeighborOf[i] = lo;
            let hi = 1;
            for (let j = 2; j < i; j++) {
                if (xs[j] > xs[i] && xs[j] < xs[hi]) {
                    hi = j;
                }
            }
            this._highNeighborOf[i] = hi;
        }

        // Allocate scratch buffers.
        const maxHalfN = maxN >> 1;
        this._finalY = new Int32Array(numPoints);
        this._step2Flag = new Uint8Array(numPoints);
        this._floorOutput = new Float32Array(maxHalfN);
    }

    /**
     * Decodes the floor curve for one channel from an audio packet (spec §7.2.4).
     *
     * @param reader Bit reader positioned within the current audio packet.
     * @param n      Current block size.
     * @returns Linear amplitude curve of length n/2, or null if the channel is muted.
     */
    decode(reader: VorbisBitReader, n: number): Float32Array | null {
        const nonzero = reader.readFlag();
        if (!nonzero) {
            return null;
        }

        const numPoints = this._xs.length;
        const rangeY = VorbisFloor1._rangeTable[this._multiplier - 1];
        const ilogRange = VorbisBitReader.ilog(rangeY - 1);

        // Read Y values for the two implicit endpoints (X=0 and X=n/2 equivalent).
        this._finalY[0] = reader.readBits(ilogRange);
        this._finalY[1] = reader.readBits(ilogRange);

        // Read delta-encoded Y values for remaining points (spec §7.2.4).
        let xIdx = 2;
        for (let p = 0; p < this._partitions; p++) {
            const cls = this._partitionClassList[p];
            const cdim = this._classDimensions[cls];
            const csub = this._classSubclasses[cls];
            let cval = 0;

            // Decode subclass selector from master codebook if more than 1 subclass.
            if (csub > 0) {
                cval = this._codebooks[this._classMasterbooks[cls]].decodeScalar(reader);
            }

            for (let d = 0; d < cdim; d++) {
                // Extract the lowest csub bits of cval, then shift right.
                const subclass = cval & ((1 << csub) - 1);
                cval = cval >>> csub;
                const bookIdx = this._subclassBooks[cls * 8 + subclass];
                let val = 0;
                if (bookIdx >= 0) {
                    val = this._codebooks[bookIdx].decodeScalar(reader);
                }
                this._finalY[xIdx++] = val;
            }
        }

        // Step 2: amplitude prediction and flag setting (spec §7.2.4).
        // This determines which floor points are "used" based on the delta amplitudes.
        this._step2Flag[0] = 1;
        this._step2Flag[1] = 1;
        for (let i = 2; i < numPoints; i++) {
            const lo = this._lowNeighborOf[i];
            const hi = this._highNeighborOf[i];
            const predicted = VorbisFloor1._renderPoint(
                this._xs[lo],
                this._finalY[lo],
                this._xs[hi],
                this._finalY[hi],
                this._xs[i]
            );
            const val = this._finalY[i];
            const highRoom = rangeY - predicted;
            const lowRoom = predicted;
            const room = highRoom < lowRoom ? highRoom * 2 : lowRoom * 2;

            if (val !== 0) {
                this._step2Flag[lo] = 1;
                this._step2Flag[hi] = 1;
                this._step2Flag[i] = 1;
                if (val >= room) {
                    if (highRoom > lowRoom) {
                        this._finalY[i] = val - lowRoom + predicted;
                    } else {
                        this._finalY[i] = predicted - val + highRoom - 1;
                    }
                } else {
                    if (val & 1) {
                        this._finalY[i] = predicted - ((val + 1) >> 1);
                    } else {
                        this._finalY[i] = predicted + (val >> 1);
                    }
                }
            } else {
                this._step2Flag[i] = 0;
                this._finalY[i] = predicted;
            }
        }

        // Render the piecewise-linear floor curve into the output buffer.
        const halfN = n >> 1;
        this._renderFloor(halfN);
        return this._floorOutput.slice(0, halfN);
    }

    // -------------------------------------------------------------------------
    // Private helpers
    // -------------------------------------------------------------------------

    /** Renders the piecewise-linear curve into `_floorOutput[0..halfN)`. */
    private _renderFloor(halfN: number): void {
        const floorDb = VorbisLookupTables.floorDb;
        const numPoints = this._xs.length;
        const multiplier = this._multiplier;

        // Walk sorted points left to right, drawing line segments.
        // Y values are pre-multiplied so that the Bresenham stepper
        // operates in the multiplied domain and the table lookup is direct.
        let lx = 0;
        let ly = this._finalY[this._sortedOrder[0]] * multiplier;

        for (let si = 1; si < numPoints; si++) {
            const oi = this._sortedOrder[si];
            if (this._step2Flag[oi] === 0) {
                continue;
            }

            const rx = this._xs[oi];
            const ry = this._finalY[oi] * multiplier;

            const clampedRx = rx < halfN ? rx : halfN;
            VorbisFloor1._renderLineSegment(lx, ly, clampedRx, ry, floorDb, this._floorOutput);
            lx = rx;
            ly = ry;
            if (rx >= halfN) {
                break;
            }
        }

        // Fill any remaining samples to the right of the last point.
        if (lx < halfN) {
            const amp = floorDb[ly < 256 ? ly : 255];
            for (let x = lx; x < halfN; x++) {
                this._floorOutput[x] = amp;
            }
        }
    }

    /**
     * Renders one line segment of the floor curve (spec §7.2.4 render_line).
     * Uses midpoint Bresenham with pre-multiplied Y values as dB table indices.
     */
    private static _renderLineSegment(
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        floorDb: Float32Array,
        output: Float32Array
    ): void {
        const dy = y1 - y0;
        const adx = x1 - x0;
        if (adx <= 0) {
            return;
        }
        let ady = dy < 0 ? -dy : dy;
        const b = (dy / adx) | 0;
        const sy = dy < 0 ? -1 : 1;
        let err = -adx;

        // Process first point before the loop.
        output[x0] = floorDb[y0 < 256 ? y0 : 255];
        ady -= (b < 0 ? -b : b) * adx;

        let x = x0;
        let y = y0;
        while (++x < x1) {
            y += b;
            err += ady;
            if (err >= 0) {
                err -= adx;
                y += sy;
            }
            output[x] = floorDb[y < 256 ? y : 255];
        }
    }

    /**
     * Renders a single point on the floor curve using linear interpolation
     * between its two neighbours (spec §7.2.4 render_point).
     */
    private static _renderPoint(x0: number, y0: number, x1: number, y1: number, x: number): number {
        const dy = y1 - y0;
        const adx = x1 - x0;
        const ady = dy < 0 ? -dy : dy;
        const err = ady * (x - x0);
        const off = (err / adx) | 0;
        return dy < 0 ? y0 - off : y0 + off;
    }

    /** Builds a sort-order index array for the X positions in ascending order. */
    private _buildSortOrder(xs: Int32Array): Int32Array {
        const order = new Int32Array(xs.length);
        for (let i = 0; i < xs.length; i++) {
            order[i] = i;
        }
        // Simple insertion sort — floor point count is small (typically < 100).
        for (let i = 1; i < order.length; i++) {
            const key = order[i];
            let j = i - 1;
            while (j >= 0 && xs[order[j]] > xs[key]) {
                order[j + 1] = order[j];
                j--;
            }
            order[j + 1] = key;
        }
        return order;
    }

    // Amplitude range per multiplier value (spec §7.2.4 table).
    private static readonly _rangeTable: Int32Array = new Int32Array([256, 128, 86, 64]);
}
