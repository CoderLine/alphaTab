import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    API,
    DiagnosticCategory,
    ModuleKind,
    ModuleResolutionKind,
    type Program,
    type RawCompilerOptions,
    ScriptTarget
} from 'typescript/sync';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import CSharpEmitterContext from '../src/csharp/CSharpEmitterContext';
import CSharpTargetStrategy from '../src/csharp/CSharpTargetStrategy';
import * as cs from '../src/ir/Ir';
import * as csf from '../src/ir/IrFactory';
import { NumericKind } from '../src/numeric/NumericKind';
import { NumericConsumer } from '../src/numeric/NumericKindAnalysis';
import { ProjectLayout } from '../src/ProjectLayout';
import { NumericInvariantPass } from '../src/passes/NumericInvariantPass';
import * as ts from '../src/typescript';

const source = `
export enum Color { Red = 1, Green = 2 }

export class Kinds {
    public run(a: number, b: number, c: Color, big: bigint, flag: boolean, s: string, arr: Float32Array): void {
        const toInt = a | 0;
        const plusOne = (a & 0xff) + 1;
        const isOdd = (a & 1) === 1;
        const isB = (a & 3) === b;
        const unsigned = a >>> 0;
        const masked = (a >>> 1) & 3;
        const inverted = ~a;
        const cleared = b & ~a;
        const nested = (a << 2) | b;
        const color = c;
        const literals = [5, 2.5, 0x80000000, -1];
        const wide = big & big;
        const ratio = a / 2;
        const sample = arr[a & 7];
        const text = s + a;
        const negated = !flag;
        let acc = 0;
        acc |= a & 15;
        acc += a ^ b;
        const picked = flag ? a & 1 : a & 2;
    }
}
`;

/** One program of {@link source}, shared by all tests; each test builds its own emitter context on it. */
class TestSetup {
    private readonly _dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alphatab-numeric-kinds-'));
    private readonly _api = new API();
    private readonly _program: Program;
    private readonly _file: ts.SourceFile;

    public constructor() {
        const file = path.join(this._dir, 'input.ts');
        fs.writeFileSync(file, source);
        const options: RawCompilerOptions = {
            target: ScriptTarget.ES2022,
            module: ModuleKind.Preserve,
            moduleResolution: ModuleResolutionKind.Bundler,
            lib: ['lib.es2022.d.ts'],
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            types: [],
            configFilePath: path.join(this._dir, 'tsconfig.json')
        };
        try {
            this._program = this._api.createProgram([file], options);
            this._file = this._program.getSourceFile(file)!;
        } catch (e) {
            this._api.close();
            throw e;
        }
    }

    public diagnostics(): string[] {
        return [
            ...this._program.getSyntacticDiagnostics(),
            ...this._program.getProgramDiagnostics(),
            ...this._program.getGlobalDiagnostics(),
            ...this._program.getSemanticDiagnostics()
        ]
            .filter(d => d.category === DiagnosticCategory.Error)
            .map(d => d.text);
    }

    public createContext(): { context: CSharpEmitterContext; file: ts.SourceFile } {
        const context = new CSharpEmitterContext(
            this._api,
            this._program,
            this._dir,
            this._dir,
            ctx => new CSharpTargetStrategy(ctx),
            new ProjectLayout(this._dir)
        );
        return { context, file: this._file };
    }

    public dispose(): void {
        try {
            this._program.dispose();
        } finally {
            this._api.close();
            fs.rmSync(this._dir, { recursive: true, force: true });
        }
    }

    /** The expression whose source text is `text`, searched within the initializer of local `local`. */
    public static find(file: ts.SourceFile, local: string, text: string): ts.Expression {
        let declaration: ts.VariableDeclaration | undefined;
        const visit = (node: ts.Node): void => {
            if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === local) {
                declaration = node;
            }
            node.forEachChild(visit);
        };
        visit(file);
        expect(declaration, `local ${local}`).toBeDefined();
        let found: ts.Expression | undefined;
        const search = (node: ts.Node): void => {
            if (!found && ts.isExpression(node) && node.getText(file) === text) {
                found = node;
            }
            node.forEachChild(search);
        };
        search(declaration!.initializer!);
        expect(found, `${text} in ${local}`).toBeDefined();
        return found!;
    }

    /** The expression statement whose source text is `text`. */
    public static statement(file: ts.SourceFile, text: string): ts.Expression {
        let found: ts.Expression | undefined;
        const visit = (node: ts.Node): void => {
            if (ts.isExpressionStatement(node) && node.getText(file) === text) {
                found = node.expression;
            }
            node.forEachChild(visit);
        };
        visit(file);
        expect(found, text).toBeDefined();
        return found!;
    }

    public static local(file: ts.SourceFile, name: string): ts.VariableDeclaration {
        let found: ts.VariableDeclaration | undefined;
        const visit = (node: ts.Node): void => {
            if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
                found = node;
            }
            node.forEachChild(visit);
        };
        visit(file);
        return found!;
    }

    public static parameter(file: ts.SourceFile, name: string): ts.ParameterDeclaration {
        let found: ts.ParameterDeclaration | undefined;
        const visit = (node: ts.Node): void => {
            if (ts.isParameterDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
                found = node;
            }
            node.forEachChild(visit);
        };
        visit(file);
        return found!;
    }
}

let setup: TestSetup;

beforeAll(() => {
    setup = new TestSetup();
    expect(setup.diagnostics()).toEqual([]);
});

afterAll(() => {
    setup?.dispose();
});

describe('NumericKindAnalysis', () => {
    it('classifies bit operations as int32 and widens them outside integer consumers', () => {
        const { context, file } = setup.createContext();
        const kinds = context.numericKinds;

        const toInt = TestSetup.find(file, 'toInt', 'a | 0');
        expect(kinds.kindOf(toInt)).toBe(NumericKind.Int32);
        expect(kinds.consumerOf(toInt)).toBe(NumericConsumer.Value);
        expect(kinds.emittedKindOf(toInt)).toBe(NumericKind.Double);

        const plusOne = TestSetup.find(file, 'plusOne', 'a & 0xff');
        expect(kinds.kindOf(plusOne)).toBe(NumericKind.Int32);
        expect(kinds.consumerOf(plusOne)).toBe(NumericConsumer.DoubleOperand);
        expect(kinds.emittedKindOf(plusOne)).toBe(NumericKind.Double);
        expect(kinds.kindOf(TestSetup.find(file, 'plusOne', '(a & 0xff) + 1'))).toBe(NumericKind.Double);

        const nested = TestSetup.find(file, 'nested', 'a << 2');
        expect(kinds.consumerOf(nested)).toBe(NumericConsumer.BitOperand);
        expect(kinds.emittedKindOf(nested)).toBe(NumericKind.Int32);
        expect(kinds.isIntegerOperationResult(nested)).toBe(true);
        expect(kinds.emittedKindOf(TestSetup.find(file, 'nested', '(a << 2) | b'))).toBe(NumericKind.Double);

        const sampleIndex = TestSetup.find(file, 'sample', 'a & 7');
        expect(kinds.consumerOf(sampleIndex)).toBe(NumericConsumer.Value);
        expect(kinds.emittedKindOf(sampleIndex)).toBe(NumericKind.Double);

        const picked = TestSetup.find(file, 'picked', 'a & 1');
        expect(kinds.emittedKindOf(picked)).toBe(NumericKind.Double);
    });

    it('keeps a compared bit result integer only against integer comparands', () => {
        const { context, file } = setup.createContext();
        const kinds = context.numericKinds;

        const againstLiteral = TestSetup.find(file, 'isOdd', 'a & 1');
        expect(kinds.consumerOf(againstLiteral)).toBe(NumericConsumer.Comparison);
        expect(kinds.emittedKindOf(againstLiteral)).toBe(NumericKind.Int32);

        const againstDouble = TestSetup.find(file, 'isB', 'a & 3');
        expect(kinds.consumerOf(againstDouble)).toBe(NumericConsumer.Comparison);
        expect(kinds.emittedKindOf(againstDouble)).toBe(NumericKind.Double);

        expect(kinds.kindOf(TestSetup.find(file, 'isOdd', '(a & 1) === 1'))).toBe(NumericKind.Boolean);
    });

    it('gives the unsigned shift uint32, reinterpreted as int32 only inside bit operations', () => {
        const { context, file } = setup.createContext();
        const kinds = context.numericKinds;

        const unsigned = TestSetup.find(file, 'unsigned', 'a >>> 0');
        expect(kinds.kindOf(unsigned)).toBe(NumericKind.Uint32);
        expect(kinds.emittedKindOf(unsigned)).toBe(NumericKind.Double);

        const masked = TestSetup.find(file, 'masked', 'a >>> 1');
        expect(kinds.kindOf(masked)).toBe(NumericKind.Uint32);
        expect(kinds.consumerOf(masked)).toBe(NumericConsumer.BitOperand);
        expect(kinds.emittedKindOf(masked)).toBe(NumericKind.Int32);
    });

    it('widens bitwise not outside integer consumers', () => {
        const { context, file } = setup.createContext();
        const kinds = context.numericKinds;

        const inverted = TestSetup.find(file, 'inverted', '~a');
        expect(kinds.kindOf(inverted)).toBe(NumericKind.Int32);
        expect(kinds.emittedKindOf(inverted)).toBe(NumericKind.Double);

        const cleared = TestSetup.find(file, 'cleared', '~a');
        expect(kinds.consumerOf(cleared)).toBe(NumericConsumer.BitOperand);
        expect(kinds.emittedKindOf(cleared)).toBe(NumericKind.Int32);
        // the bit operation still applies ToInt32 to it
        expect(kinds.isIntegerOperationResult(cleared)).toBe(false);
    });

    it('classifies literals, enums, bigints and non-numbers', () => {
        const { context, file } = setup.createContext();
        const kinds = context.numericKinds;

        expect(kinds.kindOf(TestSetup.find(file, 'literals', '5'))).toBe(NumericKind.Int32);
        expect(kinds.kindOf(TestSetup.find(file, 'literals', '2.5'))).toBe(NumericKind.Double);
        expect(kinds.kindOf(TestSetup.find(file, 'literals', '0x80000000'))).toBe(NumericKind.Double);
        expect(kinds.kindOf(TestSetup.find(file, 'literals', '-1'))).toBe(NumericKind.Double);

        const color = TestSetup.find(file, 'color', 'c');
        expect(kinds.kindOf(color)).toBe(NumericKind.Enum);
        expect(kinds.isEnumValue(color)).toBe(true);

        expect(kinds.kindOf(TestSetup.find(file, 'wide', 'big & big'))).toBe(NumericKind.Int64);
        expect(kinds.kindOf(TestSetup.find(file, 'ratio', 'a / 2'))).toBe(NumericKind.Double);
        expect(kinds.kindOf(TestSetup.find(file, 'text', 's + a'))).toBe(NumericKind.None);
        expect(kinds.kindOf(TestSetup.find(file, 'negated', '!flag'))).toBe(NumericKind.Boolean);
    });

    it('classifies compound assignment operands', () => {
        const { context, file } = setup.createContext();
        const kinds = context.numericKinds;

        const orAssign = TestSetup.statement(file, 'acc |= a & 15;') as ts.BinaryExpression;
        expect(kinds.kindOf(orAssign)).toBe(NumericKind.Double);
        expect(kinds.consumerOf(orAssign.right)).toBe(NumericConsumer.CompoundBitValue);
        expect(kinds.emittedKindOf(orAssign.right)).toBe(NumericKind.Int32);

        const plusAssign = TestSetup.statement(file, 'acc += a ^ b;') as ts.BinaryExpression;
        expect(kinds.consumerOf(plusAssign.right)).toBe(NumericConsumer.OtherBinary);
        expect(kinds.emittedKindOf(plusAssign.right)).toBe(NumericKind.Int32);
    });

    it('declares every number slot as double', () => {
        const { context, file } = setup.createContext();
        const kinds = context.numericKinds;

        expect(kinds.declaredKindOf(TestSetup.parameter(file, 'a'))).toBe(NumericKind.Double);
        expect(kinds.declaredKindOf(TestSetup.parameter(file, 'c'))).toBe(NumericKind.Enum);
        expect(kinds.declaredKindOf(TestSetup.parameter(file, 'big'))).toBe(NumericKind.Int64);
        expect(kinds.declaredKindOf(TestSetup.parameter(file, 'flag'))).toBe(NumericKind.Boolean);
        expect(kinds.declaredKindOf(TestSetup.local(file, 'toInt'))).toBe(NumericKind.Double);
        expect(kinds.declaredKindOf(TestSetup.local(file, 'acc'))).toBe(NumericKind.Double);
        expect(kinds.declaredKindOf(TestSetup.local(file, 'text'))).toBe(NumericKind.None);
    });
});

class InvariantSetup {
    /** A method returning `double` whose body is `return <value>;`, inside a source file. */
    public static methodReturning(build: (parent: cs.Node) => cs.Expression): cs.SourceFile {
        const file = {
            nodeType: cs.SyntaxKind.SourceFile,
            parent: null,
            fileName: 'Test.cs',
            usings: [],
            namespace: null!
        } as unknown as cs.SourceFile;
        const method = {
            nodeType: cs.SyntaxKind.MethodDeclaration,
            parent: file,
            name: 'test',
            parameters: [],
            returnType: null!,
            body: null!
        } as unknown as cs.MethodDeclaration;
        method.returnType = csf.primitiveType(method, cs.PrimitiveType.Double);
        const body: cs.Block = { nodeType: cs.SyntaxKind.Block, parent: method, statements: [] };
        method.body = body;
        const statement: cs.ReturnStatement = { nodeType: cs.SyntaxKind.ReturnStatement, parent: body };
        statement.expression = build(statement);
        body.statements.push(statement);
        (file as unknown as { members: cs.Node[] }).members = [method];
        return file;
    }

    public static run(file: cs.SourceFile): string[] {
        const { context } = setup.createContext();
        new NumericInvariantPass().run([file], context);
        return context.diagnostics.map(d => d.text);
    }

    public static bitAnd(parent: cs.Node): cs.BinaryExpression {
        const bin = csf.binaryExpression(parent, null!, '&', null!);
        bin.left = csf.castToPrimitive(bin, cs.PrimitiveType.Int, csf.identifier(bin, 'x'));
        bin.right = csf.numericLiteral(bin, '255');
        return bin;
    }
}

describe('NumericInvariantPass', () => {
    it('reports an integer division', () => {
        const file = InvariantSetup.methodReturning(parent => {
            const division = csf.binaryExpression(parent, null!, '/', null!);
            division.left = InvariantSetup.bitAnd(division);
            division.right = csf.numericLiteral(division, '2');
            return csf.castToPrimitive(parent, cs.PrimitiveType.Double, division);
        });
        expect(InvariantSetup.run(file)).toEqual(['Internal transpiler error (numeric invariant): integer division']);
    });

    it('accepts a division with a double operand', () => {
        const file = InvariantSetup.methodReturning(parent => {
            const division = csf.binaryExpression(parent, null!, '/', null!);
            division.left = InvariantSetup.bitAnd(division);
            division.right = csf.castToPrimitive(division, cs.PrimitiveType.Double, csf.numericLiteral(division, '2'));
            return division;
        });
        expect(InvariantSetup.run(file)).toEqual([]);
    });

    it('reports an integer returned from a double method without a conversion', () => {
        const file = InvariantSetup.methodReturning(parent => InvariantSetup.bitAnd(parent));
        expect(InvariantSetup.run(file)).toEqual([
            'Internal transpiler error (numeric invariant): integer stored into a double slot without a conversion'
        ]);
    });

    it('accepts converted integers and integer constants in double slots', () => {
        const widened = InvariantSetup.methodReturning(parent =>
            csf.castToPrimitive(parent, cs.PrimitiveType.Double, InvariantSetup.bitAnd(parent))
        );
        expect(InvariantSetup.run(widened)).toEqual([]);

        const constant = InvariantSetup.methodReturning(parent => {
            const negative = csf.prefixUnary(parent, '-', null!);
            negative.operand = csf.numericLiteral(negative, '1');
            return negative;
        });
        expect(InvariantSetup.run(constant)).toEqual([]);
    });
});
