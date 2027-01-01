/** @target web */
import type { Expectation } from 'test/Expectation';
import { ExpectationCases } from 'test/ExpectationCases';
import { describe, expect, it } from 'vitest';

describe('VitestExpectationTests', () => {
    it('the-table-has-the-rules-of-vitest', () => {
        const passes = (actual: unknown, isNegated: boolean, assertion: (e: Expectation) => void) => {
            const assertions = isNegated ? expect(actual).not : expect(actual);
            try {
                assertion(assertions as unknown as Expectation);
                return true;
            } catch {
                return false;
            }
        };
        const wrong: string[] = [];
        ExpectationCases.run((label, actual, assertion, expected) => {
            if (passes(actual, false, assertion) !== (expected ?? false)) {
                wrong.push(label);
            }
            if (passes(actual, true, assertion) !== !(expected ?? true)) {
                wrong.push(`not ${label}`);
            }
        });
        expect(wrong).toEqual([]);
    });
});
