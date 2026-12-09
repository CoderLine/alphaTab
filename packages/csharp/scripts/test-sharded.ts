// Runs the C# tests in several `dotnet test` processes at once, each running a disjoint set of test
// classes sequentially.
//
// Usage: tsx scripts/test-sharded.ts [--shards <n>] [--record-timings] [-- <dotnet test arguments>]
//   --record-timings  rewrites test-timings.json from the durations of this run
import childProcess from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));
const srcDir = path.resolve(__dirname, '../src');
const testProject = 'AlphaTab.Test/AlphaTab.Test.csproj';
const timingsFile = path.resolve(__dirname, 'test-timings.json');

// test-timings.json lists only classes at least this slow (seconds); every other class gets the
// default weight. The weights only balance the shards, all classes run regardless.
const recordThreshold = 0.5;
const defaultWeight = 0.05;

const separator = process.argv.indexOf('--');
const ownArgs = separator === -1 ? process.argv.slice(2) : process.argv.slice(2, separator);
const dotnetTestArgs = separator === -1 ? [] : process.argv.slice(separator + 1);
const shardsArg = ownArgs.indexOf('--shards');
const shardCount = shardsArg === -1 ? 3 : Number.parseInt(ownArgs[shardsArg + 1], 10);
const recordTimings = ownArgs.includes('--record-timings');
if (!(shardCount >= 1)) {
    throw new Error(`Invalid --shards value: ${ownArgs[shardsArg + 1]}`);
}

function runSync(args: string[]): void {
    const result = childProcess.spawnSync('dotnet', args, { cwd: srcDir, stdio: 'inherit' });
    if (result.status !== 0) {
        throw new Error(`dotnet ${args[0]} failed with exit code ${result.status ?? result.signal}`);
    }
}

function listTestClasses(workDir: string): string[] {
    const assembly = childProcess
        .execFileSync('dotnet', ['msbuild', testProject, '-getProperty:TargetPath', '-p:Configuration=Release'], {
            cwd: srcDir,
            encoding: 'utf8'
        })
        .trim();
    const listFile = path.join(workDir, 'tests.txt');
    runSync(['vstest', assembly, '--ListFullyQualifiedTests', `--ListTestsTargetPath:${listFile}`]);
    const classes = new Set<string>();
    for (const line of fs.readFileSync(listFile, 'utf8').split(/\r?\n/)) {
        const methodSeparator = line.lastIndexOf('.');
        if (methodSeparator > 0) {
            classes.add(line.substring(0, methodSeparator));
        }
    }
    if (classes.size === 0) {
        throw new Error('Test discovery found no test classes');
    }
    return [...classes].sort();
}

function partition(classes: string[]): string[][] {
    const timings: Record<string, number> = fs.existsSync(timingsFile)
        ? JSON.parse(fs.readFileSync(timingsFile, 'utf8'))
        : {};
    const weight = (c: string) => timings[c] ?? defaultWeight;
    const shards = Array.from({ length: shardCount }, () => ({ weight: 0, classes: [] as string[] }));
    // longest processing time first: each class goes to the currently lightest shard
    for (const c of [...classes].sort((a, b) => weight(b) - weight(a))) {
        const lightest = shards.reduce((min, s) => (s.weight < min.weight ? s : min));
        lightest.weight += weight(c);
        lightest.classes.push(c);
    }
    return shards.map(s => s.classes).filter(s => s.length > 0);
}

const escapeFilterValue = (v: string) => v.replace(/[\\()&|=!~]/g, '\\$&');

const children = new Set<childProcess.ChildProcess>();

function runShard(index: number, total: number, classes: string[], workDir: string): Promise<number> {
    const filter = classes.map(c => `ClassName=${escapeFilterValue(c)}`).join('|');
    const args = ['test', '-c', 'Release', '--no-build', '--filter', filter];
    if (recordTimings) {
        args.push('--logger', `trx;LogFileName=shard-${index}.trx`, '--results-directory', workDir);
    }
    // last, as it may end with runsettings after a `--`
    args.push(...dotnetTestArgs);
    const start = Date.now();
    const child = childProcess.spawn('dotnet', args, { cwd: srcDir, stdio: ['ignore', 'pipe', 'pipe'] });
    children.add(child);
    // output is printed per shard once it finishes: interleaved lines of concurrent shards would be
    // unreadable, and prefixing lines would break GitHub workflow commands written by the logger
    const output: Buffer[] = [];
    child.stdout!.on('data', d => output.push(d));
    child.stderr!.on('data', d => output.push(d));
    return new Promise(resolve => {
        const finish = (exitCode: number) => {
            children.delete(child);
            const seconds = ((Date.now() - start) / 1000).toFixed(1);
            console.log(
                `\n=== C# test shard ${index + 1}/${total} (${classes.length} classes, ${seconds}s): exit code ${exitCode} ===`
            );
            process.stdout.write(Buffer.concat(output));
            resolve(exitCode);
        };
        child.on('error', e => {
            output.push(Buffer.from(`${e}\n`));
            finish(1);
        });
        child.on('close', code => finish(code ?? 1));
    });
}

function writeTimings(workDir: string): void {
    const timings: Record<string, number> = {};
    for (const file of fs.readdirSync(workDir).filter(f => f.endsWith('.trx'))) {
        const trx = fs.readFileSync(path.join(workDir, file), 'utf8');
        const classById = new Map<string, string>();
        for (const m of trx.matchAll(/<UnitTest [^>]*\bid="([^"]+)"[\s\S]*?<TestMethod [^>]*\bclassName="([^"]+)"/g)) {
            classById.set(m[1], m[2]);
        }
        for (const m of trx.matchAll(/<UnitTestResult [^>]*>/g)) {
            const testId = /\btestId="([^"]+)"/.exec(m[0])?.[1];
            const duration = /\bduration="(\d+):(\d+):([\d.]+)"/.exec(m[0]);
            const className = testId ? classById.get(testId) : undefined;
            if (className && duration) {
                const seconds = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]);
                timings[className] = (timings[className] ?? 0) + seconds;
            }
        }
    }
    const slow = Object.keys(timings)
        .filter(c => timings[c] >= recordThreshold)
        .sort()
        .map(c => [c, Math.round(timings[c] * 10) / 10]);
    fs.writeFileSync(timingsFile, `${JSON.stringify(Object.fromEntries(slow), null, 4)}\n`);
    console.log(`Wrote ${slow.length} class timings to ${timingsFile}`);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
        for (const child of children) {
            child.kill(signal);
        }
        process.exit(130);
    });
}

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alphatab-csharp-tests-'));
try {
    runSync(['build', '-c', 'Release']);
    const shards = partition(listTestClasses(workDir));
    const exitCodes = await Promise.all(shards.map((classes, i) => runShard(i, shards.length, classes, workDir)));
    const failed = exitCodes.map((code, i) => (code === 0 ? -1 : i + 1)).filter(i => i > 0);
    if (failed.length > 0) {
        console.error(`\nC# test shards failed: ${failed.join(', ')} of ${shards.length}`);
        process.exitCode = 1;
    } else {
        console.log(`\nAll ${shards.length} C# test shards passed`);
        if (recordTimings) {
            writeTimings(workDir);
        }
    }
} finally {
    fs.rmSync(workDir, { recursive: true, force: true });
}
