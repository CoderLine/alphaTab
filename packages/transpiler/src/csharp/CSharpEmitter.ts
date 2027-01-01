import type { API } from 'typescript/sync';
import AstTransformer from '../AstTransformer';
import { transpileFilter } from '../BuilderHelpers';
import type { TranspilerDiagnostic } from '../Diagnostics';
import type { ProjectLayout } from '../ProjectLayout';
import { CallbackOverloadsPass } from '../passes/CallbackOverloadsPass';
import { ExtensionMethodsPass } from '../passes/ExtensionMethodsPass';
import { type IrPass, PassPipeline } from '../passes/IrPass';
import { NumericApiPass } from '../passes/NumericApiPass';
import { NumericInvariantPass } from '../passes/NumericInvariantPass';
import { ResolveTypesPass } from '../passes/ResolveTypesPass';
import { RewriteVisibilitiesPass } from '../passes/RewriteVisibilitiesPass';
import { SmartCastLoweringPass } from '../passes/SmartCastLoweringPass';
import { UnboxedClassesPass } from '../passes/UnboxedClassesPass';
import { UnusedMembersPass } from '../passes/UnusedMembersPass';
import type * as ts from '../typescript';
import CSharpAstPrinter from './CSharpAstPrinter';
import CSharpEmitterContext from './CSharpEmitterContext';
import { CSharpLanguage } from './CSharpLanguage';
import CSharpTargetStrategy from './CSharpTargetStrategy';

/** Pass list applied after the C# transformer runs and before the printer. */
const CSHARP_PASSES: readonly IrPass[] = [
    new ResolveTypesPass(),
    new CallbackOverloadsPass(),
    new UnboxedClassesPass(),
    new SmartCastLoweringPass(),
    new ExtensionMethodsPass(),
    new RewriteVisibilitiesPass(),
    new NumericApiPass(),
    new NumericInvariantPass(),
    new UnusedMembersPass()
];

export default function createEmit(srcOutDir: string, testOutDir: string) {
    return (program: ts.Program, diagnostics: TranspilerDiagnostic[], layout: ProjectLayout | undefined, api: API) => {
        const context = new CSharpEmitterContext(
            api,
            program,
            srcOutDir,
            testOutDir,
            ctx => new CSharpTargetStrategy(ctx),
            layout
        );
        console.log('[C#] Transforming to C# AST');
        for (const file of program.getRootFileNames().filter(transpileFilter)) {
            const sourceFile = program.getSourceFile(file)!;
            const transformer = new AstTransformer(sourceFile, context, CSharpLanguage);
            transformer.transform();
        }

        const pipeline = new PassPipeline(CSHARP_PASSES, msg => console.log(`[C#] ${msg}`));
        pipeline.run(context.sourceFiles, context);

        if (!context.hasErrors) {
            console.log(`[C#] Writing Results (${context.sourceFiles.length} files)`);
            for (const file of context.sourceFiles) {
                const printer = new CSharpAstPrinter(file, context);
                printer.print();
                diagnostics.push(...printer.diagnostics);
            }
        }

        diagnostics.push(...context.diagnostics);
    };
}
