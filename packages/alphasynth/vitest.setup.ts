import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Fixtures are addressed relative to the package root (`test-data/...`); pin the cwd so any launcher works.
process.chdir(dirname(fileURLToPath(import.meta.url)));
