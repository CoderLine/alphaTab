/// <reference types="vitest" />
import { resolve } from 'node:path';

const SRC = resolve(__dirname, '../alphasynth/src');

export default {
    resolve: {
        alias: [
            { find: /^@coderline\/alphasynth$/, replacement: `${SRC}/alphaSynth.main.ts` },
            { find: /^@coderline\/alphasynth\/(.*)$/, replacement: `${SRC}/$1` }
        ]
    },
    test: {
        root: resolve(__dirname),
        include: ['test/**/*.test.ts'],
        globals: true,
        testTimeout: 300_000,
        pool: 'forks' as const,
        maxWorkers: 1
    }
};
