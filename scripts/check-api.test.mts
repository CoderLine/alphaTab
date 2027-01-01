import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { describeDiff, diffFolders } from './check-api.mts';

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
            '### lib',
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
            '',
            '### other',
            '',
            'Removed or changed:',
            '',
            '```diff',
            '-class Gone {',
            '-}',
            '```',
            ''
        ];
        assert.equal(report({ lib: beat, other: ['class Gone {', '}'] }, { lib: changed }), expected.join('\n'));
    });

    it('cuts a list that is too long for a job summary', () => {
        const members = Array.from({ length: 10_000 }, (_, i) => `    member${i}: string;`);
        const result = report({}, { lib: ['class Large {', ...members, '}'] });
        assert.ok(result.length < 101_000);
        assert.match(result, /: string;\n```\n\nThe list is too long and was cut here\.\n$/);
    });
});
