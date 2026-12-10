import { resolve } from 'node:path';
import { transform } from 'esbuild';
import { defineConfig, type Plugin, type UserConfig } from 'vite';
import { addDts } from '../tooling/src/vite';

/** Whole-chunk esbuild minification (whitespace, syntax, local names); `_`-prefixed members stay intact. */
const minifyChunks: Plugin = {
    name: 'alphasynth-minify-chunks',
    async renderChunk(code) {
        const result = await transform(code, { minify: true, format: 'esm', target: 'es2022' });
        return { code: result.code, map: null };
    }
};

export default defineConfig(({ mode }) => {
    const minified = mode === 'min';
    const config: UserConfig = {
        plugins: minified ? [minifyChunks] : [],
        build: {
            lib: {
                entry: {
                    'alphaSynth.main': resolve(__dirname, 'src/alphaSynth.main.ts'),
                    'alphaSynth.core': resolve(__dirname, 'src/alphaSynth.core.ts'),
                    'alphaSynth.worker': resolve(__dirname, 'src/alphaSynth.worker.ts'),
                    'alphaSynth.worker.sf2': resolve(__dirname, 'src/alphaSynth.worker.sf2.ts'),
                    'alphaSynth.worklet': resolve(__dirname, 'src/alphaSynth.worklet.ts')
                },
                fileName: (_fmt, name) => (minified ? `${name}.min.mjs` : `${name}.mjs`)
            },
            rollupOptions: {
                output: [{ format: 'es', chunkFileNames: minified ? '[name]-[hash].min.js' : '[name]-[hash].js' }],
                external: []
            },
            outDir: 'dist',
            // the declaration emit writes to dist/types before the bundle is written
            emptyOutDir: false,
            sourcemap: false,
            minify: false
        }
    };
    if (!minified) {
        addDts(config, __dirname);
    }
    return config;
});
