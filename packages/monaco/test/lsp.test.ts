import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PassThrough } from 'node:stream';
import { startLanguageServer } from '@coderline/alphatab-language-server/server/common';
import { addTextMateGrammarSupport, registerAlphaTexGrammar } from '@coderline/alphatab-monaco';
import { basicEditorLspIntegration } from '@coderline/alphatab-monaco/lsp';
import * as monaco from 'monaco-editor';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createConnection, StreamMessageReader, StreamMessageWriter } from 'vscode-languageserver/node';
import type { StreamWorker } from './streamTransport';

describe('basicEditorLspIntegration', () => {
    let provider: monaco.languages.CompletionItemProvider | undefined;
    beforeAll(async () => {
        const require = createRequire(import.meta.url);
        const wasm = fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
        await registerAlphaTexGrammar(addTextMateGrammarSupport(wasm.buffer.slice(0) as ArrayBuffer));

        const register = monaco.languages.registerCompletionItemProvider;
        vi.spyOn(monaco.languages, 'registerCompletionItemProvider').mockImplementation((languageId, p) => {
            provider = p;
            return register(languageId, p);
        });
    });
    afterAll(() => {
        vi.restoreAllMocks();
    });

    async function suggest(text: string, lineNumber: number, column: number) {
        const toServer = new PassThrough();
        const toClient = new PassThrough();
        const serverConnection = createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient));
        startLanguageServer(serverConnection);
        const worker: StreamWorker = { input: toClient, output: toServer };

        const model = monaco.editor.createModel(text, 'alphatex');
        const editor = { getModel: () => model } as unknown as monaco.editor.IStandaloneCodeEditor;
        const integration = await basicEditorLspIntegration(editor, worker as unknown as Worker, {
            languageId: 'alphatex'
        });
        try {
            const result = await provider!.provideCompletionItems(
                model,
                new monaco.Position(lineNumber, column),
                { triggerKind: monaco.languages.CompletionTriggerKind.Invoke },
                new monaco.CancellationTokenSource().token
            );
            return { model, suggestions: result!.suggestions };
        } finally {
            integration.dispose();
            serverConnection.dispose();
            toServer.destroy();
            toClient.destroy();
        }
    }

    function accept(model: monaco.editor.ITextModel, item: monaco.languages.CompletionItem) {
        const range = 'replace' in item.range ? item.range.replace : item.range;
        model.applyEdits([{ range, text: item.insertText }]);
        return model.getValue();
    }

    it('words include the backslash of metadata tags', () => {
        const model = monaco.editor.createModel('\\title "Song"', 'alphatex');
        expect(model.getWordAtPosition(new monaco.Position(1, 4))).toEqual({
            word: '\\title',
            startColumn: 1,
            endColumn: 7
        });
        model.dispose();
    });

    it('replaces a partly typed metadata tag', async () => {
        const { model, suggestions } = await suggest('\\ti', 1, 4);
        const title = suggestions.find(s => (s.label as monaco.languages.CompletionItemLabel).label === '\\title')!;
        expect(title).toBeDefined();
        expect(accept(model, title)).toBe('\\title "$1"$0');
        model.dispose();
    });

    it('replaces a partly typed property', async () => {
        const { model, suggestions } = await suggest('C4 {slu', 1, 8);
        const slur = suggestions.find(s => (s.label as monaco.languages.CompletionItemLabel).label === 'slur')!;
        expect(slur).toBeDefined();
        expect(accept(model, slur).startsWith('C4 {slur')).toBe(true);
        expect(model.getValue()).not.toMatch(/slu\s*slur/);
        model.dispose();
    });
});
