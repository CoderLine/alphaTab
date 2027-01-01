import { PrettyFormat, SnapshotFileRepository } from 'test/PrettyFormat';
import { TestPlatform } from 'test/TestPlatform';

/**
 * What `expect` and the start of a test become in the tests translated to other languages.
 * @partial
 * @internal
 */
export class TestGlobals {
    public static expect(actual: unknown, message: string = ''): Expectation {
        return new Expectation(actual, message, false);
    }

    public static fail(message: string): void {
        throw new Error(message);
    }

    /**
     * The first call of every translated test.
     * @param name the names of its suites and its own one, joined by ` > `
     * @param snapshotFile the file with the snapshots of its suite, empty if there is none
     */
    public static startTest(name: string, snapshotFile: string): void {
        TestPlatform.currentTest = name;
        SnapshotFileRepository.currentFile = snapshotFile;
    }
}

/**
 * The assertions of `expect` with the rules of vitest, as far as our tests use them. A value the platform cannot
 * compare as vitest does, such as the properties of an object, fails with and without `not()`.
 * @internal
 */
export class Expectation {
    private readonly _actual: unknown;
    private readonly _message: string;
    private readonly _isNegated: boolean;

    public constructor(actual: unknown, message: string, isNegated: boolean) {
        this._actual = actual;
        this._message = message;
        this._isNegated = isNegated;
    }

    public not(): Expectation {
        return new Expectation(this._actual, this._message, !this._isNegated);
    }

    /** The equality of `Object.is`: `NaN` equals itself, 0 and -0 differ. */
    public toBe(expected: unknown): void {
        this._check(Expectation._isSame(this._actual, expected), 'to be', expected);
    }

    /** Compares the elements of lists, typed arrays, maps and sets, at any depth. */
    public toEqual(expected: unknown): void {
        this._check(Expectation._isEqual(this._actual, expected), 'to equal', expected);
    }

    public toBeTruthy(): void {
        this._check(Expectation._isTruthy(this._actual), 'to be truthy');
    }

    public toBeFalsy(): void {
        this._check(!Expectation._isTruthy(this._actual), 'to be falsy');
    }

    public toBeNull(): void {
        this._check(this._actual === null, 'to be null');
    }

    public toBeUndefined(): void {
        this._check(this._actual === undefined, 'to be undefined');
    }

    public toBeDefined(): void {
        this._check(this._actual !== undefined, 'to be defined');
    }

    public toBeGreaterThan(expected: number): void {
        this._check(this._number() > expected, 'to be greater than', expected);
    }

    public toBeGreaterThanOrEqual(expected: number): void {
        this._check(this._number() >= expected, 'to be greater than or equal to', expected);
    }

    public toBeLessThan(expected: number): void {
        this._check(this._number() < expected, 'to be less than', expected);
    }

    public toBeLessThanOrEqual(expected: number): void {
        this._check(this._number() <= expected, 'to be less than or equal to', expected);
    }

    public toBeCloseTo(expected: number, digits: number = 2): void {
        const actual = this._number();
        const isClose = actual === expected || Math.abs(actual - expected) < Math.pow(10, -digits) / 2;
        this._check(isClose, `with ${digits} digits to be close to`, expected);
    }

    /** Whether a text has this part, or a list, a typed array or a set this element. */
    public toContain(expected: unknown): void {
        let found = false;
        if (typeof this._actual === 'string') {
            found = (this._actual as string).includes(expected as string);
        } else {
            for (const element of this._elements()) {
                // as `===`: `NaN` is not found, 0 finds -0
                if (typeof element === 'number' && typeof expected === 'number') {
                    found = found || (element as number) === (expected as number);
                } else {
                    found = found || Expectation._isSame(element, expected);
                }
            }
        }
        this._check(found, 'to contain', expected);
    }

    public toHaveLength(expected: number): void {
        let length = 0;
        if (typeof this._actual === 'string') {
            length = (this._actual as string).length;
        } else {
            for (const _ of this._elements()) {
                length++;
            }
        }
        this._check(length === expected, 'to have the length', expected);
    }

    public toBeInstanceOf(type: unknown): void {
        this._check(TestPlatform.isInstance(this._actual, type), `to be an instance of ${type}`);
    }

    /**
     * @param expected a part of the message, or the class of the error; `null` for any error
     */
    public toThrow(expected: unknown = null): void {
        if (typeof this._actual !== 'function') {
            this._fail('to be a function');
        }

        let thrown: Error | null = null;
        try {
            (this._actual as () => void)();
        } catch (e) {
            thrown = e as Error;
        }

        let isExpected = thrown !== null;
        let text = 'to throw';
        if (typeof expected === 'string') {
            isExpected = thrown !== null && thrown!.message.includes(expected as string);
            text = `to throw an error with "${expected as string}"`;
        } else if (expected !== null) {
            isExpected = thrown !== null && TestPlatform.isInstance(thrown, expected);
            text = `to throw ${expected}`;
        }
        this._check(isExpected, `${text}, got ${thrown === null ? 'no error' : thrown!.message}`);
    }

    public toMatchSnapshot(hint: string = ''): void {
        const error = SnapshotFileRepository.match(TestPlatform.currentTest, hint, this._actual);
        if (error !== null) {
            throw new Error(`${this._message}${error}`);
        }
    }

    private _check(isTrue: boolean, text: string, expected?: unknown): void {
        if (isTrue === this._isNegated) {
            this._fail(expected === undefined ? text : `${text} ${PrettyFormat.format(expected)}`);
        }
    }

    private _fail(text: string): void {
        const actual = PrettyFormat.format(this._actual);
        throw new Error(`${this._message} expected ${actual} ${this._isNegated ? 'not ' : ''}${text}`.trim());
    }

    private _number(): number {
        if (typeof this._actual !== 'number') {
            throw new Error(`${this._message} expected a number, got ${PrettyFormat.format(this._actual)}`.trim());
        }
        return this._actual as number;
    }

    private _elements(): Iterable<unknown> {
        const elements = TestPlatform.elementsOf(this._actual);
        if (elements === null || this._actual instanceof Map) {
            throw new Error(`${this._message} expected a list, got ${PrettyFormat.format(this._actual)}`.trim());
        }
        return elements!;
    }

    private static _isTruthy(value: unknown): boolean {
        switch (typeof value) {
            case 'boolean':
                return value as boolean;
            case 'number':
                return (value as number) !== 0 && !Number.isNaN(value as number);
            case 'string':
                return (value as string).length > 0;
            default:
                return value !== null && value !== undefined;
        }
    }

    private static _isSame(a: unknown, b: unknown): boolean {
        const type = typeof a;
        if (type !== typeof b) {
            return false;
        }
        switch (type) {
            case 'boolean':
                return (a as boolean) === (b as boolean);
            case 'number':
                const x = a as number;
                const y = b as number;
                // the sign of 0 is the one of its reciprocal
                return x === y ? x !== 0 || 1 / x === 1 / y : Number.isNaN(x) && Number.isNaN(y);
            case 'string':
                return (a as string) === (b as string);
            default:
                return a === b;
        }
    }

    private static _isEqual(a: unknown, b: unknown): boolean {
        const type = PrettyFormat.collectionType(a);
        if (type !== PrettyFormat.collectionType(b)) {
            return false;
        }
        switch (type) {
            case 'Map':
                return Expectation._hasEqualEntries(a, b);
            case 'Set':
                return Expectation._hasEqualItems(TestPlatform.listOf(a), TestPlatform.listOf(b));
            case '':
                if (Expectation._isSame(a, b)) {
                    return true;
                }
                if (Expectation._isObject(a) && Expectation._isObject(b)) {
                    throw new Error(
                        `cannot compare the properties of ${PrettyFormat.format(a)} and ${PrettyFormat.format(b)}`
                    );
                }
                return false;
            default:
                return Expectation._areEqualLists(TestPlatform.listOf(a), TestPlatform.listOf(b));
        }
    }

    private static _isObject(value: unknown): boolean {
        return typeof value === 'object' && value !== null;
    }

    private static _areEqualLists(a: unknown[], b: unknown[]): boolean {
        if (a.length !== b.length) {
            return false;
        }
        for (let i = 0; i < a.length; i++) {
            if (!Expectation._isEqual(a[i], b[i])) {
                return false;
            }
        }
        return true;
    }

    /** The entries in any order. */
    private static _hasEqualEntries(a: unknown, b: unknown): boolean {
        const others = Array.from(TestPlatform.entriesOf(b));
        let count = 0;
        for (const [key, value] of TestPlatform.entriesOf(a)) {
            if (!others.some(e => Expectation._isEqual(key, e[0]) && Expectation._isEqual(value, e[1]))) {
                return false;
            }
            count++;
        }
        return count === others.length;
    }

    /** The items in any order. */
    private static _hasEqualItems(a: unknown[], b: unknown[]): boolean {
        for (const item of a) {
            let found = false;
            for (const other of b) {
                found = found || Expectation._isEqual(item, other);
            }
            if (!found) {
                return false;
            }
        }
        return a.length === b.length;
    }
}
