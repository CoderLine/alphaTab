import { PassThrough } from 'node:stream';
import { startLanguageServer } from '@coderline/alphatab-language-server/server/common';
import {
    createConnection,
    createProtocolConnection,
    DidOpenTextDocumentNotification,
    InitializeRequest,
    type ProtocolConnection,
    StreamMessageReader,
    StreamMessageWriter
} from 'vscode-languageserver/node';

/**
 * A language server running in the test process, connected through streams, with one opened document.
 */
export interface TestLanguageServer {
    readonly connection: ProtocolConnection;
    readonly uri: string;
    dispose(): void;
}

export async function startTestLanguageServer(text: string): Promise<TestLanguageServer> {
    const toServer = new PassThrough();
    const toClient = new PassThrough();
    const serverConnection = createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient));
    startLanguageServer(serverConnection);

    const connection = createProtocolConnection(new StreamMessageReader(toClient), new StreamMessageWriter(toServer));
    connection.listen();
    await connection.sendRequest(InitializeRequest.type, {
        processId: null,
        rootUri: null,
        capabilities: {}
    });

    const uri = 'file:///test.atex';
    await connection.sendNotification(DidOpenTextDocumentNotification.type, {
        textDocument: { uri, languageId: 'alphatex', version: 1, text }
    });

    return {
        connection,
        uri,
        dispose() {
            connection.dispose();
            serverConnection.dispose();
            toServer.destroy();
            toClient.destroy();
        }
    };
}
