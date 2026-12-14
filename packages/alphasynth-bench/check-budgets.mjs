#!/usr/bin/env node
// Compares an RTF bench result to budgets.json.
// Usage: node packages/alphasynth-bench/check-budgets.mjs [--schema-only] [--budgets <file>] <result.json>
// Exit 0: schema valid and (unless --schema-only) every budget met. Exit 1: schema error, budget miss,
// or a budget that matches no scene. Exit 2: usage error.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './schema/validate.mjs';

const PKG_ROOT = dirname(fileURLToPath(import.meta.url));

function metricOf(scene, path) {
    let v = scene;
    for (const part of path.split('.')) {
        v = v?.[part];
    }
    return typeof v === 'number' ? v : null;
}

function matches(scene, match) {
    return Object.entries(match).every(([k, v]) => scene[k] === v);
}

/** Evaluates budgets against a result document; returns { rows, misses, unmatched }. */
export function evaluate(result, budgets) {
    const rows = [];
    let misses = 0;
    const unmatched = [];
    for (const b of budgets.budgets) {
        const scenes = result.scenes.filter(s => matches(s, b.match));
        if (scenes.length === 0) {
            unmatched.push(b.id);
            continue;
        }
        for (const s of scenes) {
            const value = metricOf(s, b.metric);
            const ok = value !== null && value <= b.max;
            if (!ok) {
                misses++;
            }
            rows.push({ budget: b.id, scene: s.id, metric: b.metric, value, max: b.max, ok });
        }
    }
    return { rows, misses, unmatched };
}

function main(argv) {
    let schemaOnly = false;
    let budgetsPath = resolve(PKG_ROOT, 'budgets.json');
    let resultPath = null;
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--schema-only') {
            schemaOnly = true;
        } else if (argv[i] === '--budgets') {
            budgetsPath = resolve(argv[++i] ?? '');
        } else if (resultPath === null) {
            resultPath = resolve(argv[i]);
        } else {
            console.error(`unexpected argument '${argv[i]}'`);
            return 2;
        }
    }
    if (resultPath === null) {
        console.error('usage: check-budgets.mjs [--schema-only] [--budgets <file>] <result.json>');
        return 2;
    }
    const schema = JSON.parse(readFileSync(resolve(PKG_ROOT, 'schema/rtf.schema.json'), 'utf8'));
    const result = JSON.parse(readFileSync(resultPath, 'utf8'));
    const errors = validate(schema, result);
    if (errors.length > 0) {
        console.error(`schema: ${errors.length} error(s)`);
        for (const e of errors.slice(0, 20)) {
            console.error(`  ${e}`);
        }
        return 1;
    }
    console.log(`schema: ok (${result.scenes.length} scenes, mode=${result.mode}, provisional=${result.provisional})`);
    if (schemaOnly) {
        return 0;
    }
    const budgets = JSON.parse(readFileSync(budgetsPath, 'utf8'));
    const { rows, misses, unmatched } = evaluate(result, budgets);
    for (const r of rows) {
        const v = r.value === null ? 'n/a' : r.value.toFixed(4);
        console.log(
            `${r.ok ? 'ok  ' : 'MISS'} ${r.budget.padEnd(14)} ${r.scene.padEnd(31)} ${r.metric} ${v} <= ${r.max}`
        );
    }
    for (const id of unmatched) {
        console.log(`MISS ${id.padEnd(14)} no scene matches this budget`);
    }
    const total = misses + unmatched.length;
    console.log(total === 0 ? 'budgets: all met' : `budgets: ${total} miss(es)`);
    return total === 0 ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
