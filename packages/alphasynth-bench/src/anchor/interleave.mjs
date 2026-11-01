import { spawnSync } from 'node:child_process';

const cwd = new URL('../..', import.meta.url).pathname;
const atTs = new URL('../../../alphatab/tsconfig.json', import.meta.url).pathname;
const jobs = [
    ['src/anchor/alphasynth.ts', { FX: '0' }],
    ['src/anchor/spessa.ts', { FX: '0' }],
    ['src/anchor/alphatab.ts', { TSX_TSCONFIG_PATH: atTs }],
    ['src/anchor/alphasynth.ts', { FX: '1' }],
    ['src/anchor/spessa.ts', { FX: '1' }]
];
const rounds = Number(process.env.ROUNDS ?? 3);
for (let r = 0; r < rounds; r++) {
    for (const [file, env] of jobs) {
        const res = spawnSync('node', ['--expose-gc', '--import', 'tsx', file], {
            cwd,
            env: { ...process.env, ...env },
            encoding: 'utf8',
            timeout: 300000
        });
        const line = (res.stdout ?? '').split('\n').find(l => l.startsWith('{"engine"'));
        console.log(`round ${r} ${line ?? `FAILED ${res.status} ${res.stderr?.slice(-300)}`}`);
    }
}
