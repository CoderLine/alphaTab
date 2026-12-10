/**
 * Metadata returned after loading a sound bank.
 *
 * Used to communicate bank identity back to the caller so the UI can
 * display loaded banks and the caller can reference them for removal.
 *
 * @record
 *
 * @internal
 */
export interface SoundBankInfo {
    /** Unique integer ID assigned during parsing (from the RIFF data). */
    bankId: number;
    /** Human-readable name from the `INAM` INFO chunk. */
    name: string;
}
