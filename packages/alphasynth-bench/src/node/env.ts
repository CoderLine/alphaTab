import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import { REPO_ROOT } from './scenes';

export interface Environment {
    hostname: string;
    cpuModel: string;
    cpuCount: number;
    platform: string;
    arch: string;
    nodeVersion: string;
    v8Version: string;
    totalMemBytes: number;
    loadAvg: number[];
    gitSha: string | null;
    gitDirtySrc: boolean | null;
    cpuGovernor: string | null;
    platformProfile: string | null;
    gcExposed: boolean;
}

function readTrimmed(path: string): string | null {
    try {
        return readFileSync(path, 'utf8').trim();
    } catch {
        return null;
    }
}

function git(args: string[]): string | null {
    try {
        return execFileSync('git', args, {
            cwd: REPO_ROOT,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore']
        }).trim();
    } catch {
        return null;
    }
}

/** Distinct scaling governors across all CPUs, joined with ','; null when cpufreq is not exposed. */
function governors(): string | null {
    const seen = new Set<string>();
    for (let i = 0; i < os.cpus().length; i++) {
        const g = readTrimmed(`/sys/devices/system/cpu/cpu${i}/cpufreq/scaling_governor`);
        if (g !== null) {
            seen.add(g);
        }
    }
    return seen.size === 0 ? null : [...seen].join(',');
}

export function collectEnvironment(): Environment {
    const cpus = os.cpus();
    const dirty = git(['status', '--porcelain', '--', 'packages/alphasynth/src']);
    return {
        hostname: os.hostname(),
        cpuModel: cpus[0]?.model.trim() ?? 'unknown',
        cpuCount: cpus.length,
        platform: process.platform,
        arch: process.arch,
        nodeVersion: process.version,
        v8Version: process.versions.v8,
        totalMemBytes: os.totalmem(),
        loadAvg: os.loadavg(),
        gitSha: git(['rev-parse', 'HEAD']),
        gitDirtySrc: dirty === null ? null : dirty.length > 0,
        cpuGovernor: governors(),
        platformProfile: readTrimmed('/sys/firmware/acpi/platform_profile'),
        gcExposed: typeof (globalThis as { gc?: () => void }).gc === 'function'
    };
}
