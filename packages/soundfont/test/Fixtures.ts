import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { BuildOptions } from 'src/build/BuildBank';
import { OwnWorkSource, type SourceRecord } from 'src/build/Register';
import type { BankManifest, OutputName } from 'src/manifest/Model';

export const PackageRoot: string = resolve(__dirname, '..');

/** A fresh directory below the ignored `out/` folder. */
export function tempDir(name: string): string {
    const dir = join(PackageRoot, 'out', 'test', name);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    return dir;
}

export function removeDir(dir: string): void {
    rmSync(dir, { recursive: true, force: true });
}

export function record(id: string, status: string): SourceRecord {
    return {
        id,
        name: `Source ${id}`,
        url: `https://example.org/${id}`,
        rights_holder: 'Example',
        license: 'CC0-1.0',
        license_url: 'https://creativecommons.org/publicdomain/zero/1.0/legalcode',
        status,
        status_reason: status === 'cleared' ? 'CC0 by the rights holder' : 'licence unclear'
    };
}

export function writeRegister(dir: string, records: Array<SourceRecord>): string {
    const path = join(dir, 'register.json');
    writeFileSync(path, JSON.stringify(records));
    return path;
}

/**
 * Program 0 plays an unlooped one-second tone (compresses well, stored as Vorbis in the SF3) below
 * key 60 and a looped single-cycle wave (smaller raw than as a stream, stored as PCM) from key 60.
 */
export function mixedManifest(source: string = OwnWorkSource.id): BankManifest {
    return {
        name: 'mixed test',
        outputs: { small: { sampleRate: 22050, quality: 3 }, medium: { sampleRate: 44100, quality: 6 } },
        parts: [
            {
                samples: [
                    { id: 'tone', name: 'tone', source, wave: { shape: 'sine', rootKey: 57, maxKey: 61, seconds: 1 } },
                    { id: 'cycle', name: 'cycle', source, wave: { shape: 'saw', rootKey: 72, maxKey: 127 } }
                ],
                instruments: [
                    {
                        id: 'mixed',
                        name: 'mixed',
                        zones: [
                            { keyRange: [0, 59], sample: 'tone' },
                            {
                                keyRange: [60, 127],
                                sample: 'cycle',
                                generators: { [GeneratorType.SampleModes]: LoopMode.Loop }
                            }
                        ]
                    }
                ],
                presets: [{ name: 'Mixed', bank: 0, program: 0, zones: [{ instrument: 'mixed' }] }]
            }
        ]
    };
}

export function options(manifest: BankManifest, output: OutputName, dir: string, registerPath: string): BuildOptions {
    return {
        manifest,
        output,
        outDir: dir,
        mastersRoot: dir,
        registerPath,
        cacheDir: join(PackageRoot, 'cache'),
        baseName: 'test'
    };
}
