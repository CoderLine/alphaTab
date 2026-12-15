import type { Readable, Writable } from 'node:stream';
import {
    createProtocolConnection,
    StreamMessageReader,
    StreamMessageWriter
} from 'vscode-languageserver-protocol/node';

/**
 * A stand-in for the web entry of `vscode-languageserver-protocol`, which resolves only under the `browser`
 * condition: the "worker" passed to the integration carries the streams to an in-process language server.
 */
export interface StreamWorker {
    readonly input: Readable;
    readonly output: Writable;
}

export class BrowserMessageReader extends StreamMessageReader {
    public constructor(worker: StreamWorker) {
        super(worker.input);
    }
}

export class BrowserMessageWriter extends StreamMessageWriter {
    public constructor(worker: StreamWorker) {
        super(worker.output);
    }
}

export { createProtocolConnection };
