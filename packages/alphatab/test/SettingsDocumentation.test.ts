/** @target web */
import fs from 'node:fs';
import {
    type Expression,
    getJSDocTags,
    getTextOfJSDocComment,
    isIdentifier,
    isNumericLiteral,
    isPrefixUnaryExpression,
    isPropertyAccessExpression,
    isPropertyDeclaration,
    type Node,
    SyntaxKind
} from 'typescript/ast';
import { API } from 'typescript/sync';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * The website reference shows `@defaultValue` as the default of each setting,
 * so it must state the value the property is initialized with. Checked are numeric,
 * boolean and enum member initializers; other defaults are documented in their JSON form.
 */
describe('SettingsDocumentationTests', () => {
    const files = [
        'src/CoreSettings.ts',
        'src/DisplaySettings.ts',
        'src/ExporterSettings.ts',
        'src/ImporterSettings.ts',
        'src/NotationSettings.ts',
        'src/PlayerSettings.ts',
        'src/RenderingResources.ts',
        'src/exporter/AlphaTexExporterSettings.ts',
        'src/exporter/Gp7ExporterSettings.ts'
    ];

    let api: API;
    beforeAll(() => {
        api = new API({ cwd: process.cwd() });
    });
    afterAll(() => {
        api.close();
    });

    function isComparable(initializer: Expression, documented: string): boolean {
        if (isPropertyAccessExpression(initializer)) {
            // enum members are documented by name (a number is reported as a mismatch); static fields
            // holding fonts or engraving defaults are documented by their JSON value
            return isIdentifier(initializer.expression) && /^([A-Z]\w*\.\w+|-?[\d.]+)$/.test(documented);
        }
        return (
            isNumericLiteral(initializer) ||
            (isPrefixUnaryExpression(initializer) && isNumericLiteral(initializer.operand)) ||
            initializer.kind === SyntaxKind.TrueKeyword ||
            initializer.kind === SyntaxKind.FalseKeyword
        );
    }

    function sameValue(documented: string, initializer: string): boolean {
        const documentedNumber = Number(documented);
        const initializerNumber = Number(initializer);
        if (!Number.isNaN(documentedNumber) && !Number.isNaN(initializerNumber)) {
            return documentedNumber === initializerNumber;
        }
        return documented === initializer;
    }

    it('default-values-match-initializers', () => {
        const mismatches: string[] = [];
        let checked = 0;
        for (const file of files) {
            using retained = api.createSourceFile(file, fs.readFileSync(file, 'utf8'));
            const source = retained.sourceFile;
            const visit = (node: Node) => {
                if (isPropertyDeclaration(node) && node.initializer) {
                    for (const tag of getJSDocTags(node)) {
                        if (tag.tagName.text !== 'defaultValue') {
                            continue;
                        }
                        // only plain code values like `6` or `LayoutMode.Page`; prose and expressions are skipped
                        const match = /^`([^`]+)`$/.exec(getTextOfJSDocComment(tag.comment)?.trim() ?? '');
                        if (!match || !isComparable(node.initializer, match[1])) {
                            continue;
                        }
                        checked++;
                        const initializer = node.initializer.getText(source);
                        if (!sameValue(match[1], initializer)) {
                            mismatches.push(
                                `${file} ${node.name.getText(source)}: @defaultValue ${match[1]}, initializer ${initializer}`
                            );
                        }
                    }
                }
                node.forEachChild(visit);
            };
            visit(source);
        }
        expect(checked).toBeGreaterThan(50);
        expect(mismatches).toEqual([]);
    });
});
