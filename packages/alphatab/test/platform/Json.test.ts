import { describe, expect, it } from 'vitest';
describe('JsonTests', () => {
    it('quoteJsonStringEmpty', () => {
        expect(JSON.stringify('')).toBe('""');
    });

    it('quoteJsonStringAscii', () => {
        expect(JSON.stringify('Test')).toBe('"Test"');
    });

    it('quoteJsonStringQuote', () => {
        expect(JSON.stringify('"')).toBe('"\\""');
    });

    it('quoteJsonStringEscapes', () => {
        expect(JSON.stringify('\b')).toBe('"\\b"');
        expect(JSON.stringify('\t')).toBe('"\\t"');
        expect(JSON.stringify('\n')).toBe('"\\n"');
        /*@target web*/
        expect(JSON.stringify('\f')).toBe('"\\f"');
        expect(JSON.stringify('\r')).toBe('"\\r"');
        expect(JSON.stringify('\\')).toBe('"\\\\"');
    });

    it('quoteJsonStringNonReadable', () => {
        expect(JSON.stringify('\u001B\u001B')).toBe('"\\u001b\\u001b"');
    });

    it('quoteJsonStringSurrogates', () => {
        expect(JSON.stringify('\udc00\udc00')).toBe('"\\udc00\\udc00"');
    });

    it('quoteJsonStringSurrogatePair', () => {
        // cat emoji 😸
        expect(JSON.stringify('\uD83D\uDE38')).toBe('"😸"');
        // hand emoji (color adjusted) 🤘🏻
        expect(JSON.stringify('\uD83E\uDD18\uD83C\uDFFB')).toBe('"🤘🏻"');
    });
});
