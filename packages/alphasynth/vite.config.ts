import { resolve } from 'node:path';
import { defineConfig, minify, type Plugin } from 'vite';

/** Whole-chunk minification (whitespace, syntax, local names); `_`-prefixed members stay intact. */
const minifyChunks: Plugin = {
    name: 'alphasynth-minify-chunks',
    async renderChunk(code, chunk) {
        const result = await minify(chunk.fileName, code, { module: true, compress: { target: 'es2022' } });
        if (result.errors.length > 0) {
            this.error(`Minifying ${chunk.fileName} failed: ${result.errors.map(e => e.message).join('\n')}`);
        }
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
