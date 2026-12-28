import { AuditRender } from 'test/test-helpers/AuditRender';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';

/**
 * SF2 whose presets tell the selected bank apart by pitch. Every preset is program 0 and plays one
 * looped 441 Hz sine (period 100 at 44.1 kHz, root key 69) transposed by its own coarse tune
 * (generator 51), so key 69 sounds at 441 × 2^(semitones / 12) Hz:
 *
 * | bank (`phdr.wBank`) | semitones |
 * |---|---|
 * | 0 | 0 |
 * | 1 | 3 |
 * | 7 | 5 |
 * | 77 | 7 |
 * | 128 (percussion) | 10 |
 * | 1000 | 12 |
 *
 * @internal
 */
export class BankSelectBank {
    static readonly key: number = 69;
    static readonly banks: Array<number> = [0, 1, 7, 77, 128, 1000];
    static readonly semitones: Array<number> = [0, 3, 5, 7, 10, 12];

    static build(): ArrayBuffer {
        const b = new Sf2Builder();
        const sine = b.addSample({ data: Sf2Builder.sine(1616, 100), sampleRate: 44100, originalPitch: 69 });
        for (let i = 0; i < BankSelectBank.banks.length; i++) {
            const bank = BankSelectBank.banks[i];
            b.addSimplePreset(`bank${bank}`, 0, bank, sine).gen(54, 1).gen(51, BankSelectBank.semitones[i]);
        }
        return b.toArrayBuffer();
    }

    /**
     * The bank whose preset sounds at `hz`, or -1 when `hz` is more than 3 % away from every preset
     * (adjacent presets are at least 2 semitones = 12 % apart).
     */
    static identify(hz: number): number {
        for (let i = 0; i < BankSelectBank.banks.length; i++) {
            const expected = 441 * Math.pow(2, BankSelectBank.semitones[i] / 12);
            if (Math.abs(hz - expected) < expected * 0.03) {
                return BankSelectBank.banks[i];
            }
        }
        return -1;
    }

    /** The bank whose preset sounds in the last `frames` frames of `left`. */
    static identifyTail(left: Float32Array, sampleRate: number, frames: number): number {
        return BankSelectBank.identify(AuditRender.zeroCrossingHz(left, sampleRate, left.length - frames));
    }
}
