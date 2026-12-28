import type * as alphaTab from '@coderline/alphatab';
import type { createConnection as createBrowserConnection } from 'vscode-languageserver/browser';
import type { createConnection as createNodeConnection } from 'vscode-languageserver/node';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import type { Diagnostic } from '@coderline/alphatab-language-server/server/types';

export type NodeConnection = ReturnType<typeof createNodeConnection>;
export type BrowserConnection = ReturnType<typeof createBrowserConnection>;

export type Connection = NodeConnection | BrowserConnection;

export interface AlphaTexTextDocument extends TextDocument {
    score?: alphaTab.model.Score;
    ast?: alphaTab.importer.alphaTex.AlphaTexScoreNode;
    diagnostics?: Diagnostic[];
    diagnosticsResultId?: string;
}

export {
    type CompletionItem,
    CompletionItemKind,
    type Diagnostic,
    DiagnosticSeverity,
    type DocumentDiagnosticReport,
    DocumentDiagnosticReportKind,
    type Hover,
    type InitializeParams,
    type InitializeResult,
    InsertTextFormat,
    ParameterInformation,
    PositionEncodingKind,
    type Range,
    type RemoteConsole,
    type SignatureHelp,
    SignatureInformation,
    type TextDocumentPositionParams,
    TextDocumentSyncKind,
    TextDocuments,
    TextEdit,
    uinteger
} from 'vscode-languageserver';
export { TextDocument } from 'vscode-languageserver-textdocument';
