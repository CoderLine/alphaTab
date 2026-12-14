import { defineVitestConfig } from '../tooling/src/vitest';

export default defineVitestConfig({ environment: 'jsdom', setupFiles: ['test/setup.ts'] });
