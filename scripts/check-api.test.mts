import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { accept, comparePlatform, describeDiff, diffFolders } from './check-api.mts';

describe('describeDiff', () => {
    let dir: string;

    beforeEach(() => {
        dir = mkdtempSync(path.join(os.tmpdir(), 'alphatab-check-api-'));
    });

    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    function report(next: Record<string, string[]>, pending: Record<string, string[]>) {
        for (const [folder, files] of Object.entries({ next, pending })) {
            mkdirSync(path.join(dir, folder));
            for (const [name, lines] of Object.entries(files)) {
                writeFileSync(path.join(dir, folder, `${name}.api`), `${lines.join('\n')}\n`);
            }
        }
        return describeDiff(diffFolders(path.join(dir, 'next'), path.join(dir, 'pending')));
    }

    const beat = ['// index.d.ts', 'class Beat {', '    a: string;', '    b: string;', '    c: string;', '}'];

    it('is empty without changes', () => {
        assert.equal(report({ lib: beat }, { lib: beat }), '');
    });

    it('shows changes and additions of each package with the types they belong to', () => {
        const changed = [
            '// index.d.ts',
            'class Beat {',
            '    a: number;',
            '    b: string;',
            '    b2: string;',
            '    c: string;',
            '}',
            'namespace model {',
            '    export {',
            '        Beat,',
            '    }',
            '}'
        ];
        const expected = [
            '',
            '#### lib',
            '',
            'Removed or changed:',
            '',
            '```diff',
            ' // index.d.ts',
            ' class Beat {',
            '-    a: string;',
            '+    a: number;',
            '```',
            '',
            'Added:',
            '',
            '```diff',
            ' // index.d.ts',
            ' class Beat {',
            '+    b2: string;',
            '+namespace model {',
            '+    export {',
            '+        Beat,',
            '+    }',
            '+}',
            '```',
            ''
        ];
        assert.equal(report({ lib: beat }, { lib: changed }), expected.join('\n'));
    });

    it('cuts a list that is too long for a job summary', () => {
        const members = Array.from({ length: 10_000 }, (_, i) => `    member${i}: string;`);
        const result = report({}, { lib: ['class Large {', ...members, '}'] });
        assert.ok(result.length < 101_000);
        assert.match(result, /: string;\n```\n\nThe list is too long and was cut here\.\n$/);
    });
});

describe('API files of several platforms', () => {
    let dir: string;
    let next: string;
    let pending: string;

    beforeEach(() => {
        dir = mkdtempSync(path.join(os.tmpdir(), 'alphatab-check-api-'));
        next = path.join(dir, 'next');
        pending = path.join(dir, 'pending');
        write(next, 'web/lib.api', 'old');
        write(next, 'dotnet/Core.api', 'old');
        write(next, 'dotnet/Maui.api', 'old');
    });

    afterEach(() => {
        rmSync(dir, { recursive: true, force: true });
    });

    function write(folder: string, file: string, text: string) {
        mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
        writeFileSync(path.join(folder, file), `${text}\n`);
    }

    function compare(platform: string) {
        return comparePlatform(path.join(next, platform), path.join(pending, platform));
    }

    it('does not report what was not built as removed', () => {
        write(pending, 'dotnet/Core.api', 'old');
        assert.deepEqual(compare('web'), { changes: '', skipped: 'Not compared, because its API was not listed.\n' });
        assert.deepEqual(compare('dotnet'), {
            changes: '',
            skipped: '`Maui.api` was not compared, because its API was not listed.\n'
        });
    });

    it('reports a new platform as added', () => {
        write(pending, 'kotlin/core.api', 'new');
        assert.match(compare('kotlin').changes, /#### core\n\nAdded:\n\n```diff\n\+new\n/);
    });

    it('accepts only the files that were built', () => {
        write(pending, 'dotnet/Core.api', 'new');
        write(pending, 'kotlin/core.api', 'new');
        write(pending, 'report.md', 'report');
        assert.deepEqual(accept(next, pending), [path.join('dotnet', 'Core.api'), path.join('kotlin', 'core.api')]);
        const text = (file: string) => readFileSync(path.join(next, file), 'utf-8');
        assert.equal(text('dotnet/Core.api'), 'new\n');
        assert.equal(text('kotlin/core.api'), 'new\n');
        assert.equal(text('dotnet/Maui.api'), 'old\n');
        assert.equal(text('web/lib.api'), 'old\n');
        assert.equal(existsSync(pending), false);
    });
});
