/**
 * Argument passed to {@link SynthPlayer.bankInfo} listeners. Reports the
 * human-readable name of a sound bank shortly after it is loaded.
 *
 * @internal
 */
export class BankInfoEventArgs {
    /** Worker-side bank id (matches the protocol `bankInfo.bankId`). */
    public readonly bankId: number;
    /** Bank name as parsed from the SF2 INFO chunk. */
    public readonly name: string;

    public constructor(bankId: number, name: string) {
        this.bankId = bankId;
        this.name = name;
    }
}
