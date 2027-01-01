import { Expectation } from 'test/Expectation';
import { ExpectationCases } from 'test/ExpectationCases';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

describe('ExpectationTests', () => {
    function passes(actual: unknown, isNegated: boolean, assertion: (e: Expectation) => void): boolean {
        try {
            assertion(new Expectation(actual, '', isNegated));
            return true;
        } catch {
            return false;
        }
    }

    it('accepts-and-rejects-the-values-of-the-table', () => {
        const wrong: string[] = [];
        let count = 0;
        ExpectationCases.run((label, actual, assertion, expected) => {
            count++;
            if (passes(actual, false, assertion) !== (expected ?? false)) {
                wrong.push(label);
            }
            if (passes(actual, true, assertion) !== !(expected ?? true)) {
                wrong.push(`not ${label}`);
            }
        });
        if (wrong.length > 0 || count < 700) {
            throw new Error(`${count} cases, wrong: ${wrong.join('; ')}`);
        }
    });

    it('fails-for-objects-it-cannot-compare', () => {
        const a = new ExpectationCases();
        const b = new ExpectationCases();
        expect(passes(a, false, e => e.toEqual(a))).toBe(true);
        expect(passes(a, false, e => e.toEqual(b))).toBe(false);
        expect(passes(a, true, e => e.toEqual(b))).toBe(false);
        expect(passes([a], true, e => e.toEqual([b]))).toBe(false);
        expect(passes(a, true, e => e.toBe(b))).toBe(true);
    });

    it('names-the-values', () => {
        let message = '';
        try {
            new Expectation([1, 2], 'the list', false).toEqual([1]);
        } catch (e) {
            message = (e as Error).message;
        }
        expect(message).toContain('the list expected [');
        expect(message).toContain('] to equal [');
    });

    it('knows-the-running-test', () => {
        expect(TestPlatform.currentTestName).toBe('knows-the-running-test');
        expect(TestPlatform.currentTest).toBe('ExpectationTests > knows-the-running-test');
    });
});
