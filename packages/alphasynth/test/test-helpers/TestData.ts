import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Loads test fixtures for the transpiled test suites.
 *
 * Paths are relative to the `packages/alphasynth` package root (e.g.
 * `test-data/core/sonivox.sf2`), on every platform. The web implementation
 * reads through `node:fs`; the C# and Kotlin builds supply the `@partial`
 * members (`AlphaSynth/TestHelpers` in `packages/csharp`, `alphaSynth/testHelpers` in
 * `packages/kotlin`), resolving the package root from the
 * `ALPHASYNTH_PACKAGE_ROOT` environment variable.
 *
 * @partial
 * @internal
 */
export class TestData {
    /**
     * Reads a fixture into a fresh byte array whose `buffer` holds exactly the file contents.
     * @target web
     * @partial
     */
    public static loadBytes(path: string): Uint8Array {
        return new Uint8Array(readFileSync(resolve(TestData._packageRoot(), path)));
    }

    /** Reads a fixture into an `ArrayBuffer` of exactly the file size. */
    public static loadArrayBuffer(path: string): ArrayBuffer {
        return TestData.loadBytes(path).buffer as ArrayBuffer;
    }

    /**
     * @target web
     */
    private static _packageRoot(): string {
        // Vite reports a cwd-based `import.meta.dirname` when this module is reached through the
        // root-relative `test/...` alias, so the package root is located by its test-data folder.
        const candidates = [
            resolve(import.meta.dirname!, '../..'),
            process.cwd(),
            resolve(process.cwd(), 'packages/alphasynth')
        ];
        return candidates.find(c => existsSync(resolve(c, 'test-data'))) ?? candidates[0];
    }
}
