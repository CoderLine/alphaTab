import type { AlphaTexNodeType } from '@coderline/alphatab/importer/alphaTex/AlphaTexAst';
import type { ArgumentListParseTypesMode } from '@coderline/alphatab/importer/alphaTex/AlphaTexShared';

/**
 * The tuples `AlphaTex1LanguageDefinitions` is written with, in C# and Kotlin.
 * @target csharp
 * @target kotlin
 * @internal
 */
export class SimpleAlphaTexParameterDefinition {
    public readonly length: number = 4;
    public readonly v0: AlphaTexNodeType[];
    public readonly v1: ArgumentListParseTypesMode;
    public readonly v2: string[] | null;
    public readonly v3: string[] | null;

    public constructor(
        types: AlphaTexNodeType[],
        parseMode: ArgumentListParseTypesMode,
        allowedValues: string[] | null = null,
        reservedIdentifiers: string[] | null = null
    ) {
        this.v0 = types;
        this.v1 = parseMode;
        this.v2 = allowedValues;
        this.v3 = reservedIdentifiers;
    }
}
