import { execSync } from 'node:child_process';
import fs from 'node:fs';
import transpiler from '@coderline/alphatab-transpiler/src/TranspilerBase';
import cloneEmit from './CloneEmitter';
import { GENERATED_FILE_HEADER } from './EmitterBase';
import jsonDeclarationEmit from './JsonDeclarationEmitter';
import serializerEmit from './SerializerEmitter';
import serializerFillEmit from './SerializerFillEmitter';
import serializerSchemaEmit from './SerializerSchemaEmitter';

fs.rmSync('src/generated', { recursive: true, force: true });

transpiler(
    [
        {
            name: 'Clone',
            emit: cloneEmit
        },
        {
            name: 'Serializer',
            emit: serializerEmit
        },
        {
            name: 'Serializer Schema',
            emit: serializerSchemaEmit
        },
        {
            name: 'Serializer Test Data',
            emit: serializerFillEmit
        },
        {
            name: 'JSON Declarations',
            emit: jsonDeclarationEmit
        }
    ],
    false
);

// Write version file
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf-8'));
const { version } = packageJson;
const fileHandle = fs.openSync('src/generated/VersionInfo.ts', 'w');
const commit = execSync('git rev-parse HEAD').toString().trim();

fs.writeSync(
    fileHandle,
    `\
${GENERATED_FILE_HEADER}

/**
 * @internal
 */ 
export class VersionInfo {
    public static readonly version: string = '${version}';
    public static readonly date: string = '${new Date().toISOString()}';
    public static readonly commit: string = '${commit}';

    public static print(print: (message:string) => void) {
        print(\`alphaTab \${VersionInfo.version}\`);
        print(\`commit: \${VersionInfo.commit}\`);
        print(\`build date: \${VersionInfo.date}\`);
    }
}
`
);
fs.closeSync(fileHandle);

execSync('npx @biomejs/biome format --write src/generated test/generated', { stdio: 'inherit' });
process.exit(0);
