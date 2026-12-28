import { fileURLToPath } from 'node:url';
import { mergeConfig } from 'vitest/config';
import { defineVitestConfig } from '../tooling/src/vitest';

export default mergeConfig(defineVitestConfig({ environment: 'jsdom', setupFiles: ['test/setup.ts'] }), {
    resolve: {
        alias: {
            'vscode-languageserver-protocol/browser': fileURLToPath(new URL('test/streamTransport.ts', import.meta.url))
        }
    }
});
