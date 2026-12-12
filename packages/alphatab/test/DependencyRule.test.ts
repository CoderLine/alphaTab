/** @target web */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The modules of the new design: the services contract and the platform facades, the hosted surface with its
 * models, placements and hosts, the scroll handlers, the sources and the state.
 */
function newDesignModules(): string[] {
    const modules = [
        'AlphaTabSource.ts',
        'AlphaTabState.ts',
        'ControlDefaults.ts',
        'ScrollHandlers.ts',
        'SourceApplier.ts',
        'TrackSelection.ts',
        'platform/IPlatformFacade.ts'
    ];
    for (const folder of ['platform/hosted', 'platform/javascript/host']) {
        for (const file of fs.readdirSync(`src/${folder}`)) {
            if (file.endsWith('.ts')) {
                modules.push(`${folder}/${file}`);
            }
        }
    }
    for (const file of fs.readdirSync('src/platform', { recursive: true }) as string[]) {
        const normalized = file.split(path.sep).join('/');
        if (normalized.endsWith('PlatformFacade.ts') && normalized !== 'IPlatformFacade.ts') {
            modules.push(`platform/${normalized}`);
        }
    }
    return modules;
}

/**
 * The legacy view types and the shim layer adapting them, which the new design must not reach.
 */
const forbidden: string[] = [
    'CursorHandler.ts',
    'platform/IUiFacade.ts',
    'platform/IContainer.ts',
    'platform/Cursors.ts',
    'platform/IMouseEventArgs.ts',
    'platform/javascript/AlphaTabApi.ts',
    'platform/javascript/BrowserUiFacade.ts',
    'platform/javascript/HtmlElementContainer.ts',
    'platform/javascript/JQueryAlphaTab.ts'
];

/**
 * The API object, where the new design and the legacy members meet: the new design may reference it, the walk does
 * not follow its imports.
 */
const meetingPoint = 'AlphaTabApiBase.ts';

function isForbidden(module: string): boolean {
    return forbidden.includes(module) || module.startsWith('platform/shim/');
}

const importPattern = /(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\s+from\s+)?'@coderline\/alphatab\/([^']+)'/g;

/**
 * The modules `module` imports, types included, as paths relative to `src`.
 */
function importsOf(module: string): string[] {
    const source = fs.readFileSync(`src/${module}`, 'utf8');
    const imports: string[] = [];
    for (const match of source.matchAll(importPattern)) {
        const specifier = match[1];
        if (fs.existsSync(`src/${specifier}.ts`)) {
            imports.push(`${specifier}.ts`);
        } else if (fs.existsSync(`src/${specifier}/_barrel.ts`)) {
            imports.push(`${specifier}/_barrel.ts`);
        }
    }
    return imports;
}

describe('DependencyRuleTests', () => {
    it('new-design-reaches-no-legacy-module', () => {
        const roots = newDesignModules();
        expect(roots.length).toBeGreaterThan(15);

        // the import chain that first reached each module
        const chains = new Map<string, string[]>();
        const queue: string[] = [];
        for (const root of roots) {
            chains.set(root, [root]);
            queue.push(root);
        }
        const violations: string[] = [];
        while (queue.length > 0) {
            const module = queue.shift()!;
            const chain = chains.get(module)!;
            for (const imported of importsOf(module)) {
                if (chains.has(imported)) {
                    continue;
                }
                const importedChain = [...chain, imported];
                chains.set(imported, importedChain);
                if (isForbidden(imported)) {
                    violations.push(importedChain.join(' -> '));
                } else if (imported !== meetingPoint) {
                    queue.push(imported);
                }
            }
        }

        expect(violations).toEqual([]);
    });
});
