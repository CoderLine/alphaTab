import type ts from '@typescript/typescript6';
import { makeTypeName, toIdentifier, toPascalCase } from '../casing';
import type EmitterContextBase from '../EmitterContextBase';
import type * as cs from '../ir/Ir';
import type { TargetStrategy } from '../TargetStrategy';
import type TypeQueries from '../TypeQueries';
import { AlphaTabCore, TsBuiltin } from '../typeRegistry';

/**
 * C# implementation of the per-target customisation surface declared by
 * `TargetStrategy`. Each method body mirrors the original C# behaviour
 * that previously lived directly on `EmitterContextBase` (formerly the
 * misnamed `CSharpEmitterContext`).
 *
 * **Back-references.** After Backlog-14 B14.11 this strategy is fully
 * self-contained: no method calls back into `EmitterContextBase` at
 * runtime. The constructor accepts a context reference to match the
 * `(ctx) => TargetStrategy` factory signature shared with
 * `KotlinTargetStrategy`; the C# variant keeps only `ctx.types` for
 * reading symbol parents.
 * Per-target override-lookup tweaks are surfaced as plain data
 * (`overrideLookupAllowsInterfaces`) and consumed by
 * `EmitterContextBase.markOverride` directly. Pure naming helpers
 * (`toPascalCase`, `toIdentifier`, `makeTypeName`) come from `../casing`.
 *
 * Hook groups (mirroring the interface):
 *  - Identity / module routing: `targetTag`, `alphaSkiaModule`
 *  - Naming conventions:        `to{Method,Property,Namespace,Type}NameCase`
 *  - Core type name rewriting:  `toCoreTypeName`
 *  - Runtime type aliases:      `make{Exception,Iterable,Iterator,Generator}Type`
 *  - Module / namespace mapping: `getDefaultUsings`
 *  - Symbol name rewrites:      `getClassName`, `getNameFromSymbol`
 *  - Inheritance / overrides:   `overrideLookupAllowsInterfaces` (data)
 */
export default class CSharpTargetStrategy implements TargetStrategy {
    private readonly _types: TypeQueries;

    public constructor(ctx: EmitterContextBase) {
        this._types = ctx.types;
    }

    public readonly targetTag: string = 'csharp';

    public alphaSkiaModule(): string {
        return 'AlphaTab.Platform.Skia.AlphaSkiaBridge';
    }

    public toMethodNameCase(text: string): string {
        return toPascalCase(toIdentifier(text));
    }

    public toPropertyNameCase(text: string): string {
        return toPascalCase(toIdentifier(text));
    }

    public toNamespaceNameCase(text: string): string {
        return toPascalCase(text);
    }

    public toTypeNameCase(text: string): string {
        return toPascalCase(text);
    }

    public toCoreTypeName(s: string): string {
        if (s === TsBuiltin.Map) {
            return 'IMap';
        }
        return s;
    }

    public makeExceptionType(): string {
        // global alias
        return this.makeTypeName(TsBuiltin.Error);
    }

    public makeIntegerMinMaxFunction(name: string): string {
        return `System.Math.${name === 'min' ? 'Min' : 'Max'}`;
    }

    public makeIterableType(): string {
        return this.makeTypeName('System.Collections.Generic.IEnumerable');
    }

    public makeIteratorType(): string {
        return this.makeTypeName('System.Collections.Generic.IEnumerator');
    }

    public makeGeneratorType(): string {
        return this.makeTypeName('System.Collections.Generic.IEnumerator');
    }

    private makeTypeName(tsName: string): string {
        return makeTypeName(
            tsName,
            s => this.toTypeNameCase(s),
            s => this.toNamespaceNameCase(s)
        );
    }

    public getDefaultUsings(): string[] {
        return [
            this.toNamespaceNameCase('system'),
            `${this.toNamespaceNameCase(AlphaTabCore.rootModule)}.${this.toNamespaceNameCase('core')}`
        ];
    }

    public getClassName(type: cs.NamedTypeDeclaration, _expr?: cs.Node): string {
        return type.name;
    }

    public getNameFromSymbol(symbol: ts.Symbol): string {
        const parent = this._types.getParentOfSymbol(symbol);

        if (symbol.name === 'dispose' && (!parent || parent.name === 'SymbolConstructor')) {
            return symbol.name;
        }

        if (symbol.name === 'iterator' && (!parent || parent.name === 'SymbolConstructor')) {
            return this.toMethodNameCase('getEnumerator');
        }

        return '';
    }

    /** C#: override-lookup walks classes only (no interfaces). */
    public readonly overrideLookupAllowsInterfaces = false;
}
