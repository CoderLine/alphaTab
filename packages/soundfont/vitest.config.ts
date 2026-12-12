/// <reference types="vitest" />
import { resolve } from 'node:path';

const SRC = resolve(__dirname, '../alphasynth/src');
const ALPHATAB = resolve(__dirname, '../alphatab/src');
const OWN = resolve(__dirname, 'src');
const TEST = resolve(__dirname, 'test');

export default {
    resolve: {
        alias: [
            { find: /^@coderline\/alphasynth\/(.*)$/, replacement: `${SRC}/$1` },
            { find: /^@coderline\/alphatab\/(.*)$/, replacement: `${ALPHATAB}/$1` },
            { find: /^src\/(.*)$/, replacement: `${OWN}/$1` },
            { find: /^test\/(.*)$/, replacement: `${TEST}/$1` }
        ]
    },
    test: {
        root: resolve(__dirname),
        include: ['test/**/*.test.ts'],
        globals: true,
        testTimeout: 120_000,
        pool: 'forks' as const,
        maxWorkers: 2
    }
};
