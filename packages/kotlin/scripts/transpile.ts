import createEmit from '@coderline/alphatab-transpiler/src/kotlin/KotlinEmitter';
import transpiler from '@coderline/alphatab-transpiler/src/TranspilerBase';
import { coreSourceSets, generateCollections } from './generateCollections';

// The transpiler exits the process when it is done; the collections are generated from its output.
transpiler(
    [
        {
            name: 'Kotlin',
            emit: createEmit(coreSourceSets.mainGenerated, coreSourceSets.testGenerated)
        },
        {
            name: 'Kotlin collections',
            emit: () => {
                const count = generateCollections();
                console.log(`[Kotlin collections] Generated ${count.main} main and ${count.test} test files`);
            }
        }
    ],
    true
);
