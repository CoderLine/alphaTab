import { lspToMonacoMarker } from '@coderline/alphatab-monaco/lspMonacoMappings';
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
});
