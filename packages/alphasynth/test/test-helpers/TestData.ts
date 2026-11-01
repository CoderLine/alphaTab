import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestRunner } from 'vitest';

/**
 * Loads test fixtures for the transpiled test suites.
 *
 * Paths are relative to the `packages/alphasynth` package root (e.g.
 * `test-data/core/sonivox.sf2`), on every platform. The web implementation
 * reads through `node:fs`; the C# and Kotlin builds supply the `@partial`
 * members (`platform/test-support/`), resolving the package root from the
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
     * Skips the running test when an optional fixture is absent. Optional fixtures are not
     * committed; `npm run test-data -w packages/alphasynth` provides them.
     * @target web
     * @partial
     */
    public static skipIfMissing(path: string): void {
        if (existsSync(resolve(TestData._packageRoot(), path))) {
            return;
        }
        const test = TestRunner.getCurrentTest();
        if (!test) {
            throw new Error('TestData.skipIfMissing must be called inside a test');
        }
        test.context.skip(`${path} is missing; provide it with \`npm run test-data -w packages/alphasynth\``);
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
