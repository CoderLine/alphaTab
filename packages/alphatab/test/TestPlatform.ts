import { IOHelper } from '@coderline/alphatab/io/IOHelper';
import type { IObjectWriter } from '@coderline/alphatab/io/IObjectWriter';
import { MapObjectWriter } from '@coderline/alphatab/io/MapObjectWriter';
import fs from 'node:fs';
import path from 'node:path';

/**
 * @partial
 * @internal
 */
export class TestPlatform {
    /**
     * The Map tree that a generated serializer writes, as `JsonConverter.scoreToJsObject` builds it for scores.
     */
    public static toJson(write: (w: IObjectWriter) => void): Map<string, unknown> {
        const w = new MapObjectWriter();
        write(w);
        return w.result as Map<string, unknown>;
    }

    /**
     * @target web
     * @partial
     */
    public static throttle(action: () => void, delay: number): () => void {
        let timeoutId: NodeJS.Timeout | undefined = undefined;
        return () => {
            clearTimeout(timeoutId);
            timeoutId = setTimeout(action, delay);
        };
    }

    /**
     * Runs `action` in a later turn of the event loop, where the language has one: vitest's hook sets it. The translated
     * tests run it at once.
     */
    public static runLater: (action: () => void) => void = action => action();

    // Files: a relative path starts in the folder of the package.

    /**
     * Writes a file, and creates its folder if needed.
     * @target web
     * @partial
     */
    public static saveFile(name: string, data: Uint8Array): void {
        fs.mkdirSync(path.dirname(name), { recursive: true });
        fs.writeFileSync(name, data);
    }

    /**
     * @target web
     * @partial
     */
    public static deleteFile(name: string): void {
        fs.rmSync(name, { force: true });
    }

    /**
     * The content of a file in a buffer of its own.
     * @target web
     * @partial
     */
    public static loadFileSync(path: string): Uint8Array {
        return new Uint8Array(fs.readFileSync(path));
    }

    /**
     * The names of the files in a folder.
     * @target web
     * @partial
     */
    public static listDirectory(path: string): string[] {
        return fs
            .readdirSync(path, { withFileTypes: true })
            .filter(t => t.isFile())
            .map(t => t.name);
    }

    public static async loadFile(path: string): Promise<Uint8Array> {
        return TestPlatform.loadFileSync(path);
    }

    public static async loadFileAsString(path: string): Promise<string> {
        return TestPlatform.loadFileAsStringSync(path);
    }

    public static loadFileAsStringSync(path: string): string {
        const data = TestPlatform.loadFileSync(path);
        return IOHelper.toString(data, 'UTF-8');
    }

    public static saveFileAsString(name: string, data: string): void {
        TestPlatform.saveFile(name, IOHelper.stringToBytes(data));
    }

    public static changeExtension(file: string, extension: string): string {
        const lastDot: number = file.lastIndexOf('.');
        if (lastDot === -1) {
            return file + extension;
        }
        return file.substr(0, lastDot) + extension;
    }

    // Values of an unknown type

    /**
     * Whether `value` is an object of the class `type`.
     * @target web
     * @partial
     */
    public static isInstance(value: unknown, type: unknown): boolean {
        return value instanceof (type as new () => unknown);
    }

    /**
     * The elements of a list, a typed array or a set of any type; `null` for a value that is not a collection.
     * @target web
     * @partial
     */
    public static elementsOf(value: unknown): Iterable<unknown> | null {
        return typeof value === 'object' && value !== null && Symbol.iterator in value
            ? (value as Iterable<unknown>)
            : null;
    }

    /** A list of the {@link elementsOf} a collection. */
    public static listOf(collection: unknown): unknown[] {
        const list: unknown[] = [];
        for (const element of TestPlatform.elementsOf(collection)!) {
            list.push(element);
        }
        return list;
    }

    /**
     * The entries of a map of any type.
     * @target web
     * @partial
     */
    public static entriesOf(map: unknown): Iterable<[unknown, unknown]> {
        return (map as Map<unknown, unknown>).entries();
    }

    /**
     * @target web
     * @partial
     */
    public static getConstructorName(value: unknown): string {
        return (value as object).constructor.name;
    }

    /**
     * The numbers of an enum.
     * @target web
     * @partial
     */
    public static enumValues<T>(enumType: any): T[] {
        return Object.values(enumType).filter(k => typeof k === 'number') as T[];
    }

    /** The names of the suites and the test that runs, joined by ` > `. */
    public static currentTest: string = '';

    /** The name of the test that runs. */
    public static get currentTestName(): string {
        const names = TestPlatform.currentTest.split(' > ');
        return names[names.length - 1];
    }
}
