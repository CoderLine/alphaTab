import path from 'node:path';
import url from 'node:url';
import createEmit from '@coderline/alphatab-transpiler/src/kotlin/KotlinEmitter';
import transpiler from '@coderline/alphatab-transpiler/src/TranspilerBase';
import { generateCollections } from './generateCollections';

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));
const mainGenerated = path.resolve(__dirname, '../src/android/src/main-generated/java');

// The transpiler exits the process when it is done.
generateCollections(mainGenerated);

transpiler(
    [
        {
            name: 'Kotlin',
            emit: createEmit(mainGenerated, path.resolve(__dirname, '../src/android/src/test-generated/java'))
        }
    ],
    true
);
