import { resolve } from 'node:path';
import { transform } from 'esbuild';
import { defineConfig, type Plugin } from 'vite';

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
    return {
        plugins: minified ? [minifyChunks] : [],
        build: {
            lib: {
                entry: {
                    'alphaSynth.worker': resolve(__dirname, 'src/alphaSynth.worker.ts'),
                    'alphaSynth.worker.sf2': resolve(__dirname, 'src/alphaSynth.worker.sf2.ts'),
                    'alphaSynth.worklet': resolve(__dirname, 'src/alphaSynth.worklet.ts')
                },
                formats: ['es'],
                fileName: (_fmt, name) => (minified ? `${name}.min.mjs` : `${name}.mjs`)
            },
            rollupOptions: {
                output: { chunkFileNames: minified ? '[name]-[hash].min.js' : '[name]-[hash].js' },
                external: []
            },
            outDir: 'dist',
            emptyOutDir: !minified,
            sourcemap: false,
            minify: false
        }
    };
});
