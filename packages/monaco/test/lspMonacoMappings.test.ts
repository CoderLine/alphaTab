import { lspToMonacoCompletionItem, lspToMonacoMarker } from '@coderline/alphatab-monaco/lspMonacoMappings';
import * as monaco from 'monaco-editor';
import { describe, expect, it } from 'vitest';
import { DiagnosticSeverity } from 'vscode-languageserver-protocol';

describe('lspMonacoMappings', () => {
    const range = { start: { line: 0, character: 3 }, end: { line: 0, character: 5 } };

    it('links the code of a marker to its description', () => {
        const marker = lspToMonacoMarker({
            range,
            severity: DiagnosticSeverity.Error,
            message: 'Unexpected character',
            code: 'AT001',
            codeDescription: { href: 'https://alphatab.net/docs/alphatex/troubleshooting#at001' }
        });
        expect(typeof marker.code).toBe('object');
        const code = marker.code as { value: string; target: { toString(): string } };
        expect(code.value).toBe('AT001');
        expect(code.target.toString()).toBe('https://alphatab.net/docs/alphatex/troubleshooting#at001');
    });

    it('keeps codes without description as text', () => {
        const marker = lspToMonacoMarker({ range, message: 'Message', code: 'AT001' });
        expect(marker.code).toBe('AT001');
    });

    it('takes the range of a completion from its text edit', () => {
        const defaultRange = new monaco.Range(1, 5, 1, 5);
        const item = lspToMonacoCompletionItem(
            { label: '\\title', insertText: 'ignored', textEdit: { range, newText: '\\title' } },
            defaultRange
        );
        expect(item.insertText).toBe('\\title');
        expect(item.range).toEqual(new monaco.Range(1, 4, 1, 6));
    });

    it('maps insert and replace ranges of a completion', () => {
        const insert = { start: { line: 0, character: 3 }, end: { line: 0, character: 4 } };
        const item = lspToMonacoCompletionItem(
            { label: '\\title', textEdit: { insert, replace: range, newText: '\\title' } },
            new monaco.Range(1, 5, 1, 5)
        );
        expect(item.range).toEqual({ insert: new monaco.Range(1, 4, 1, 5), replace: new monaco.Range(1, 4, 1, 6) });
    });

    it('uses the default range for completions without text edit', () => {
        const defaultRange = new monaco.Range(1, 1, 1, 4);
        const item = lspToMonacoCompletionItem({ label: '\\title', insertText: '\\title "$1"$0' }, defaultRange);
        expect(item.insertText).toBe('\\title "$1"$0');
        expect(item.range).toBe(defaultRange);
    });
});
