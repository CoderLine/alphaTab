// Summarises V8 .cpuprofile files: self time per function (name + file:line), sorted.
// Usage: node packages/alphasynth-bench/src/micro/cpuprofile-top.mjs <file-or-dir> [--top N] [--under fnName] [--json out.json]
// --under keeps only samples whose stack contains a frame named fnName (e.g. synthesize).
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const args = process.argv.slice(2);
const target = args.find(a => !a.startsWith('--'));
const topN = Number(args[args.indexOf('--top') + 1] || 25);
const under = args.includes('--under') ? args[args.indexOf('--under') + 1] : null;
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
if (!target) {
    console.error('usage: cpuprofile-top.mjs <file-or-dir> [--top N] [--json out.json]');
    process.exit(2);
}
const files = statSync(target).isDirectory()
    ? readdirSync(target)
          .filter(f => f.endsWith('.cpuprofile'))
          .map(f => join(target, f))
    : [target];

const self = new Map();
let total = 0;
for (const file of files) {
    const prof = JSON.parse(readFileSync(file, 'utf8'));
    const byId = new Map(prof.nodes.map(n => [n.id, n]));
    const parent = new Map();
    for (const n of prof.nodes) {
        for (const c of n.children ?? []) {
            parent.set(c, n.id);
        }
    }
    const inside = new Map();
    const isUnder = id => {
        if (!under) {
            return true;
        }
        if (inside.has(id)) {
            return inside.get(id);
        }
        let cur = id;
        let hit = false;
        while (cur !== undefined) {
            if (byId.get(cur).callFrame.functionName === under) {
                hit = true;
                break;
            }
            cur = parent.get(cur);
        }
        inside.set(id, hit);
        return hit;
    };
    const dt = prof.timeDeltas;
    for (let i = 0; i < prof.samples.length; i++) {
        if (!isUnder(prof.samples[i])) {
            continue;
        }
        const node = byId.get(prof.samples[i]);
        const us = dt[i] ?? 0;
        const cf = node.callFrame;
        const key = `${cf.functionName || '(anonymous)'} ${cf.url ? basename(cf.url) : ''}:${cf.lineNumber + 1}`;
        self.set(key, (self.get(key) ?? 0) + us);
        total += us;
    }
}
const rows = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, topN);
console.log(`files=${files.length} totalMs=${(total / 1000).toFixed(0)}`);
console.log('| self % | self ms | function |');
console.log('|---:|---:|---|');
for (const [k, us] of rows) {
    console.log(`| ${((100 * us) / total).toFixed(1)} | ${(us / 1000).toFixed(0)} | ${k} |`);
}
if (jsonOut) {
    writeFileSync(
        jsonOut,
        JSON.stringify(
            rows.map(([k, us]) => ({ fn: k, selfPct: +((100 * us) / total).toFixed(2) })),
            null,
            1
        )
    );
}
