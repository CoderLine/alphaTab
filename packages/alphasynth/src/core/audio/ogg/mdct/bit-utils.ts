/**
 * Bit-manipulation helpers shared by the iMDCT FFT.
 *
 * @internal
 */
export class BitUtils {
    /**
     * Bit-reversal permutation table for radix-2 FFT reordering.
     * @param fftSize Power-of-2 FFT size.
     * @returns table where table[i] = bit-reversed i (log2(fftSize) bits).
     */
    static createBitReversalTable(fftSize: number): Uint32Array {
        const bits = Math.log2(fftSize) | 0;
        const table = new Uint32Array(fftSize);
        for (let i = 0; i < fftSize; i++) {
            let reversed = 0;
            let temp = i;
            for (let b = 0; b < bits; b++) {
                reversed = (reversed << 1) | (temp & 1);
                temp = temp >>> 1;
            }
            table[i] = reversed;
        }
        return table;
    }
}
