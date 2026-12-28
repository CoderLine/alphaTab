/**
 * A variant field typed as `ArrayBuffer`, which Kotlin represents by an inline value class
 * that cannot be `lateinit`.
 * @discriminated cmd msg.
 * @public
 */
export type Message = { cmd: 'msg.load'; buffer: ArrayBuffer; id: number } | { cmd: 'msg.stop' };

/**
 * @public
 */
export class MessageSink {
    public describe(err: Error): string {
        return err.message;
    }

    public copy(buffer: ArrayBuffer): ArrayBuffer {
        return buffer.slice(0);
    }
}
