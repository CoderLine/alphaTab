import createEmit from '@coderline/alphatab-transpiler/src/kotlin/KotlinEmitter';
import transpiler from '@coderline/alphatab-transpiler/src/TranspilerBase';
import { androidSourceSets, generateCollections } from './generateCollections';

// The transpiler exits the process when it is done; the collections are generated from its output.
transpiler(
    [
        {
            name: 'Kotlin',
            emit: createEmit(androidSourceSets.mainGenerated, androidSourceSets.testGenerated)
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
