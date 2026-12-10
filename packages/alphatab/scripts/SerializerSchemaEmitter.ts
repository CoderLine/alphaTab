/**
 * Emits a fingerprint of the field ids of all `@json` classes, so that binary data written with field ids can be
 * rejected by readers of other generator output.
 */

import type { Emitter } from '@coderline/alphatab-transpiler/src/TranspilerBase';
import * as ts from 'typescript/ast';
import * as factory from 'typescript/ast/factory';
import { createGeneratorContext, generateFile, markedDeclarations } from './EmitterBase';
import { primaryJsonName, printTypeNode, serializedFields } from './Serializer.common';
import { buildTypeSchema } from './TypeSchema';

/**
 * FNV-1a, 32 bit.
 */
function hash(text: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h;
}

const emit: Emitter['emit'] = (program, _diagnostics, layout, api) => {
    const context = createGeneratorContext(program, api, layout.projectDir);
    const classes: string[] = [];
    for (const declaration of markedDeclarations(program, 'json')) {
        const fields = serializedFields(buildTypeSchema(context, declaration)).map(
            p => `${primaryJsonName(p)}:${printTypeNode(api, p.type)}`
        );
        classes.push(`${declaration.name!.text}{${fields.join(',')}}`);
    }
    classes.sort();

    const fingerprint = factory.createPropertyDeclaration(
        [
            factory.createToken(ts.SyntaxKind.PublicKeyword),
            factory.createToken(ts.SyntaxKind.StaticKeyword),
            factory.createToken(ts.SyntaxKind.ReadonlyKeyword)
        ],
        factory.createIdentifier('fingerprint'),
        undefined,
        factory.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword),
        factory.createNumericLiteral(
            `0x${hash(classes.join(';')).toString(16).padStart(8, '0')}`,
            ts.TokenFlags.HexSpecifier
        )
    );
    const schema = factory.createClassDeclaration(
        [factory.createToken(ts.SyntaxKind.ExportKeyword)],
        factory.createIdentifier('SerializerSchema'),
        undefined,
        undefined,
        [fingerprint]
    );
    const emitContext = context.api.printer.createEmitContext();
    emitContext.addSyntheticLeadingComment(schema, ts.SyntaxKind.MultiLineCommentTrivia, '* @target web ', true, false);
    emitContext.addSyntheticLeadingComment(
        schema,
        ts.SyntaxKind.MultiLineCommentTrivia,
        '*\n * @target web\n * @internal\n ',
        true,
        false
    );
    emitContext.addSyntheticLeadingComment(
        fingerprint,
        ts.SyntaxKind.MultiLineCommentTrivia,
        `*\n * A hash of the field ids, keys and types of all serialized classes (${classes.length} classes).\n `,
        true,
        false
    );
    generateFile(context, { statements: [schema], emitContext }, 'SerializerSchema.ts');
};
export default emit;
