import type { API } from 'typescript/sync';
import AstTransformer from '../AstTransformer';
import { transpileFilter } from '../BuilderHelpers';
import type { TranspilerDiagnostic } from '../Diagnostics';
import type { ProjectLayout } from '../ProjectLayout';
import { AsyncRewritePass } from '../passes/AsyncRewritePass';
import { CallbackOverloadsPass } from '../passes/CallbackOverloadsPass';
import { DoubleSuffixPass } from '../passes/DoubleSuffixPass';
import { type IrPass, PassPipeline } from '../passes/IrPass';
import { NumericApiPass } from '../passes/NumericApiPass';
import { NumericInvariantPass } from '../passes/NumericInvariantPass';
import { PartialsPass } from '../passes/PartialsPass';
import { RecordPostProcessPass } from '../passes/RecordPostProcessPass';
import { ResolveTypesPass } from '../passes/ResolveTypesPass';
import { RewriteVisibilitiesPass } from '../passes/RewriteVisibilitiesPass';
import { SmartCastLoweringPass } from '../passes/SmartCastLoweringPass';
import { UnboxedClassesPass } from '../passes/UnboxedClassesPass';
import { UnusedMembersPass } from '../passes/UnusedMembersPass';
import type * as ts from '../typescript';
import KotlinAstPrinter from './KotlinAstPrinter';
import KotlinEmitterContext from './KotlinEmitterContext';
import { KotlinLanguage } from './KotlinLanguage';
import KotlinTargetStrategy from './KotlinTargetStrategy';

/** Pass list applied after the Kotlin transformer runs and before the printer. */
const KOTLIN_PASSES: readonly IrPass[] = [
    new ResolveTypesPass(),
    new CallbackOverloadsPass(),
    new UnboxedClassesPass(),
    new RecordPostProcessPass(),
    new SmartCastLoweringPass(),
    new AsyncRewritePass(),
    new PartialsPass(),
    new DoubleSuffixPass(),
    new RewriteVisibilitiesPass(),
    new NumericApiPass(),
    new NumericInvariantPass(),
    new UnusedMembersPass()
];

export default function createEmit(srcOutDir: string, testOutDir: string) {
    return (program: ts.Program, diagnostics: TranspilerDiagnostic[], layout: ProjectLayout | undefined, api: API) => {
        const context = new KotlinEmitterContext(
            api,
            program,
            srcOutDir,
            testOutDir,
            ctx => new KotlinTargetStrategy(ctx),
            layout
        );

        console.log('[Kotlin] Transforming to Kotlin AST');
        for (const file of program.getRootFileNames().filter(transpileFilter)) {
            const sourceFile = program.getSourceFile(file)!;
            const transformer = new AstTransformer(sourceFile, context, KotlinLanguage);
            transformer.transform();
        }

        const pipeline = new PassPipeline(KOTLIN_PASSES, msg => console.log(`[Kotlin] ${msg}`));
        pipeline.run(context.sourceFiles, context);

        if (!context.hasErrors) {
            console.log('[Kotlin] Writing Result');
            for (const file of context.sourceFiles) {
                const printer = new KotlinAstPrinter(file, context);
                printer.print();
                diagnostics.push(...printer.diagnostics);
            }
        }

        diagnostics.push(...context.diagnostics);
    };
}
