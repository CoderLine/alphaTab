import type { BankManifest } from 'src/manifest/Model';
import { DemoManifest } from 'src/manifests/Demo';
import { NylonMetaManifest, PilotManifest } from 'src/manifests/pilot/index';

/** Manifests the CLIs build by name, with the file name stem of their banks. */
export const Manifests: Readonly<Record<string, { manifest: BankManifest; baseName: string }>> = {
    demo: { manifest: DemoManifest, baseName: 'alphatab-gm-demo' },
    pilot: { manifest: PilotManifest, baseName: 'alphatab-gm-pilot' },
    'nylon-meta': { manifest: NylonMetaManifest, baseName: 'alphatab-gm-nylon-meta' }
};

/** @throws Error naming the known manifests when `name` is not one of them. */
export function manifestByName(name: string): { manifest: BankManifest; baseName: string } {
    const m = Manifests[name];
    if (m === undefined) {
        throw new Error(`unknown manifest ${name}; expected ${Object.keys(Manifests).join('|')}`);
    }
    return m;
}
