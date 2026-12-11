/**
 * Result of a single SF2 compliance test produced by `SfSpecTestRunner`.
 *
 * Immutable value object: construct one per test and collect them into an array
 * returned by `SfSpecTestRunner.run()`.
 *
 * @internal
 */
export class SfSpecTestResult {
    /** Compliance test number (1–22). */
    readonly id: number;
    /** Human-readable test name. */
    readonly name: string;
    /** True when the engine behaviour matched the expected SF2 spec value. */
    readonly passed: boolean;
    /** Short diagnostic — "ok" on pass, or a description of the mismatch on failure. */
    readonly message: string;

    constructor(id: number, name: string, passed: boolean, message: string) {
        this.id = id;
        this.name = name;
        this.passed = passed;
        this.message = message;
    }
}
