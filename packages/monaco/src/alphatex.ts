import { languageConfiguration, textMateGrammar } from '@coderline/alphatab-language-server';
import { registerGrammar } from '@coderline/alphatab-monaco/textmate';
import type { TextMateGrammarSupport } from '@coderline/alphatab-monaco/types';
import type * as monaco from 'monaco-editor';

/**
 * Registers alphaTex as language in the provided grammar support context.
 * @param grammarSupport The context for handling grammar support in Monaco.
 */
export async function registerAlphaTexGrammar(grammarSupport: TextMateGrammarSupport) {
    return registerGrammar(
        grammarSupport,
        'alphatex',
        async () => {
            return JSON.stringify(textMateGrammar);
        },
        async () => toMonacoLanguageConfiguration(languageConfiguration)
    );
}

/**
 * Converts a VS Code language configuration to Monaco, which takes the word pattern as regular expression.
 */
function toMonacoLanguageConfiguration(configuration: any): monaco.languages.LanguageConfiguration {
    return typeof configuration.wordPattern === 'string'
        ? { ...configuration, wordPattern: new RegExp(configuration.wordPattern) }
        : configuration;
}
