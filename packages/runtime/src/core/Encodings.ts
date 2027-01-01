/**
 * Texts as bytes, as the platform converts them.
 * @partial
 * @internal
 */
export class Encodings {
    /**
     * The text of `count` bytes. Bytes without a meaning become U+FFFD, and a byte order mark is part of the text.
     * @param name the name of the encoding in lower case
     * @returns `null` if the platform does not know the encoding.
     * @target web
     * @partial
     */
    public static decode(name: string, bytes: NativeArray<uint8>, start: int32, count: int32): string | null {
        try {
            const decoder = new TextDecoder(name, { ignoreBOM: true });
            return decoder.decode(Uint8Array.from(bytes).subarray(start, start + count));
        } catch {
            return null;
        }
    }

    /**
     * The bytes of a text in UTF-8.
     * @target web
     * @partial
     */
    public static encode(text: string): NativeArray<uint8> {
        return new TextEncoder().encode(text) as unknown as NativeArray<uint8>;
    }
}
