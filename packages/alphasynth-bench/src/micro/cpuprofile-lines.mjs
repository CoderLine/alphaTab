import { readdirSync, readFileSync } from 'node:fs';

const [dir, bundle] = process.argv.slice(2);
const src = readFileSync(bundle, 'utf8').split('\n');
const m = new Map();
let all = 0;
for (const f of readdirSync(dir).filter(f => f.endsWith('.cpuprofile'))) {
    const p = JSON.parse(readFileSync(`${dir}/${f}`));
    const byId = new Map(p.nodes.map(n => [n.id, n]));
    const parent = new Map();
    for (const n of p.nodes) {
        for (const c of n.children ?? []) {
            parent.set(c, n.id);
        }
    }
    const under = id => {
        while (id) {
            if (byId.get(id).callFrame.functionName === 'synthesize') {
                return true;
            }
            id = parent.get(id);
        }
        return false;
    };
    for (const n of p.nodes) {
        if (!under(n.id)) {
            continue;
        }
        for (const t of n.positionTicks ?? []) {
            m.set(t.line, (m.get(t.line) ?? 0) + t.ticks);
            all += t.ticks;
        }
    }
}
for (const [l, t] of [...m].sort((a, b) => b[1] - a[1]).slice(0, 22)) {
    console.log(`${((100 * t) / all).toFixed(1).padStart(5)}%`, l, src[l - 1].trim().slice(0, 90));
}
