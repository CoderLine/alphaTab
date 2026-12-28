import { describe, expect, it } from 'vitest';
import { type CompletionItem, CompletionRequest, type Position, type TextEdit } from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { startTestLanguageServer } from './TestLanguageServer';

describe('completion', () => {
    async function complete(text: string, position: Position): Promise<CompletionItem[]> {
        const server = await startTestLanguageServer(text);
        try {
            const response = await server.connection.sendRequest(CompletionRequest.type, {
                textDocument: { uri: server.uri },
                position
            });
            return Array.isArray(response) ? response : (response?.items ?? []);
        } finally {
            server.dispose();
        }
    }

    function accept(text: string, item: CompletionItem): string {
        const document = TextDocument.create('file:///test.atex', 'alphatex', 1, text);
        expect(item.textEdit).toBeDefined();
        return TextDocument.applyEdits(document, [item.textEdit as TextEdit, ...(item.additionalTextEdits ?? [])]);
    }

    it('replaces a partly typed metadata tag', async () => {
        const text = '\\ti';
        const items = await complete(text, { line: 0, character: 3 });
        const title = items.find(i => i.label === '\\title')!;
        expect(title).toBeDefined();
        expect((title.textEdit as TextEdit).range).toEqual({
            start: { line: 0, character: 0 },
            end: { line: 0, character: 3 }
        });
        expect(accept(text, title)).toBe('\\title "$1"$0');
    });

    it('replaces a partly typed metadata tag in a later bar', async () => {
        const text = 'C4 C4 C4 C4 |\n\\ts';
        const items = await complete(text, { line: 1, character: 3 });
        const ts = items.find(i => i.label === '\\ts')!;
        expect(ts).toBeDefined();
        expect(accept(text, ts).startsWith('C4 C4 C4 C4 |\n\\ts ')).toBe(true);
        expect(accept(text, ts)).not.toContain('\\ts\\ts');
    });

    it('replaces a partly typed property', async () => {
        const text = 'C4 {slu';
        const items = await complete(text, { line: 0, character: 7 });
        const slur = items.find(i => i.label === 'slur')!;
        expect(slur).toBeDefined();
        expect((slur.textEdit as TextEdit).range).toEqual({
            start: { line: 0, character: 4 },
            end: { line: 0, character: 7 }
        });
        expect(accept(text, slur).startsWith('C4 {slur')).toBe(true);
        expect(accept(text, slur)).not.toContain('slu slur');
    });
});
