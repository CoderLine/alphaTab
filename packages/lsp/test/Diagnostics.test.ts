import { describe, expect, it } from 'vitest';
import { DocumentDiagnosticRequest, type FullDocumentDiagnosticReport } from 'vscode-languageserver/node';
import { startTestLanguageServer } from './TestLanguageServer';

describe('diagnostics', () => {
    async function diagnosticsOf(text: string) {
        const server = await startTestLanguageServer(text);
        try {
            const report = (await server.connection.sendRequest(DocumentDiagnosticRequest.type, {
                textDocument: { uri: server.uri }
            })) as FullDocumentDiagnosticReport;
            return report.items;
        } finally {
            server.dispose();
        }
    }

    it('pads codes to three digits and links them to the troubleshooting docs', async () => {
        const items = await diagnosticsOf('C4 /x D4');
        const lexerError = items.find(d => d.code === 'AT001');
        expect(lexerError).toBeDefined();
        expect(lexerError!.codeDescription?.href).toBe('https://alphatab.net/docs/alphatex/troubleshooting#at001');
    });

    it('links semantic diagnostics', async () => {
        const items = await diagnosticsOf('\\unknownTag C4');
        const semanticError = items.find(d => d.code === 'AT204');
        expect(semanticError).toBeDefined();
        expect(semanticError!.codeDescription?.href).toBe('https://alphatab.net/docs/alphatex/troubleshooting#at204');
    });
});
