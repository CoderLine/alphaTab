import { defineVitestConfig } from '../tooling/src/vitest';

export default defineVitestConfig({
    setupFiles: ['./vitest.setup.ts']
});
