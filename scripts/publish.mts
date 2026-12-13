/**
 * Uploads the packages the platform workflows built and tested.
 *
 * Usage (in GitHub Actions):
 *
 *   node scripts/publish.mts --platform web --dir <dir> --packages <json> --tag <dist-tag> --stage <bool> \
 *       --dry-run <bool>
 *   node scripts/publish.mts --platform dotnet --dir <dir> --dry-run <bool>
 *   node scripts/publish.mts --platform kotlin --dry-run <bool>
 *
 * `web` publishes the tarballs in `dir` of the public npm packages (those not marked `private`) among the listed
 * workspace directories, e.g. `["packages/alphatab","website"]`, and writes `published_versions` to `$GITHUB_OUTPUT`.
 * `dotnet` requires the nupkg of every package in `dir` and pushes them to nuget.org with `NUGET_API_KEY`, the
 * dependencies first. `kotlin` publishes the Gradle build to Maven Central, a dry run to the local DistPath repository.
 *
 * Runs with plain `node` (no `npm ci`): only erasable TypeScript syntax and Node built-ins.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { parseArgs } from 'node:util';

const repositoryRoot = path.resolve(import.meta.dirname, '..');

/** The NuGet packages a release consists of, in push order: dependencies before the packages depending on them. */
export const nugetPackages = ['AlphaTab', 'AlphaTab.SoundFont', 'AlphaTab.Windows', 'AlphaTab.Avalonia', 'AlphaTab.Maui'];

/** The start of the tarball file names `npm pack` gives a package, followed by the version. */
export function tarballPrefix(packageName: string): string {
    return `${packageName.replace(/^@/, '').replace('/', '-')}-`;
}

/** The tarball of the npm package `packageName` among `files` and its version. */
export function findTarball(files: readonly string[], packageName: string): { file: string; version: string } {
    const prefix = tarballPrefix(packageName);
    // the version starts with a digit, which tells @coderline/alphatab from @coderline/alphatab-vite
    const matches = files.filter(
        f => f.startsWith(prefix) && /^\d/.test(f.substring(prefix.length)) && f.endsWith('.tgz')
    );
    if (matches.length !== 1) {
        throw new Error(`Expected one tarball of ${packageName}, found ${matches.length}: ${matches.join(', ')}`);
    }
    return { file: matches[0], version: matches[0].substring(prefix.length, matches[0].length - '.tgz'.length) };
}

/** The NuGet package id of a nupkg file name, e.g. `AlphaTab.Windows` of `AlphaTab.Windows.1.10.0-alpha.5.nupkg`. */
export function nugetPackageId(file: string): string | undefined {
    return /^(.+?)\.\d+\.\d+\.\d+.*\.nupkg$/.exec(file)?.[1];
}

/** The nupkgs among `files` in push order; throws on a missing or unknown package. */
export function orderNupkgs(files: readonly string[]): string[] {
    const byId = new Map<string, string>();
    for (const file of files.filter(f => f.endsWith('.nupkg'))) {
        const id = nugetPackageId(file);
        if (!id || !nugetPackages.includes(id) || byId.has(id)) {
            throw new Error(`Unexpected nupkg ${file}`);
        }
        byId.set(id, file);
    }
    const missing = nugetPackages.filter(id => !byId.has(id));
    if (missing.length > 0) {
        throw new Error(`Missing nupkgs of ${missing.join(', ')}`);
    }
    return nugetPackages.map(id => byId.get(id)!);
}

/** Runs the command; `secret` is masked in the log line. */
function exec(command: string, args: string[], cwd: string, secret = '') {
    const logged = args.map(a => (secret && a === secret ? '***' : a)).join(' ');
    console.info(`executing ${command} ${logged} in ${cwd}`);
    execFileSync(command, args, { stdio: 'inherit', cwd });
}

function writeOutput(line: string) {
    if (process.env.GITHUB_OUTPUT) {
        appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
    } else {
        console.info(line);
    }
}

function publishWeb(dir: string, workspaces: string[], tag: string, stage: boolean, dryRun: boolean) {
    const files = readdirSync(dir);
    // the website build waits until the registry serves each of these versions
    const published: Record<string, string> = {};
    for (const workspace of workspaces) {
        const packageJson = path.join(repositoryRoot, workspace, 'package.json');
        const { name, private: isPrivate } = JSON.parse(readFileSync(packageJson, 'utf-8'));
        if (isPrivate === true) {
            continue;
        }
        const { file, version } = findTarball(files, name);
        const command = stage ? ['stage', 'publish'] : ['publish'];
        // verbose logging surfaces the outcome of the OIDC token exchange
        const dryRunArgs = dryRun ? ['--dry-run', '--loglevel', 'verbose'] : [];
        const publishArgs = [path.join(dir, file), '--access', 'public', '--tag', tag, ...dryRunArgs];
        exec('npm', [...command, ...publishArgs], repositoryRoot);
        if (!dryRun) {
            published[name] = version;
        }
    }
    writeOutput(`published_versions=${JSON.stringify(published)}`);
}

function publishDotnet(dir: string, dryRun: boolean) {
    const nupkgs = orderNupkgs(readdirSync(dir));
    for (const nupkg of nupkgs) {
        if (dryRun) {
            // dotnet nuget push has no dry-run mode
            console.info(`dry run, skipping push of ${nupkg}`);
        } else {
            const apiKey = process.env.NUGET_API_KEY ?? '';
            const source = 'https://api.nuget.org/v3/index.json';
            // the snupkg next to the nupkg is pushed with it
            exec('dotnet', ['nuget', 'push', nupkg, '-k', apiKey, '-s', source, '--skip-duplicate'], dir, apiKey);
        }
    }
}

function publishKotlin(dryRun: boolean) {
    // DistPath is a local maven repository: builds and signs the publications without uploading them
    const task = dryRun ? 'publishAllPublicationsToDistPathRepository' : 'publishToMavenCentral';
    exec('./gradlew', [task], path.join(repositoryRoot, 'packages/kotlin/src'));
}

function main() {
    const args = parseArgs({
        options: {
            platform: { type: 'string' },
            dir: { type: 'string', default: '' },
            packages: { type: 'string', default: '[]' },
            tag: { type: 'string', default: '' },
            stage: { type: 'string', default: 'false' },
            'dry-run': { type: 'string', default: 'false' }
        },
        strict: true
    }).values;
    const dryRun = args['dry-run'] === 'true';
    const dir = path.resolve(args.dir!);

    switch (args.platform) {
        case 'web':
            if (!args.tag) {
                throw new Error('--tag is required for the web platform');
            }
            publishWeb(dir, JSON.parse(args.packages!), args.tag, args.stage === 'true', dryRun);
            break;
        case 'dotnet':
            publishDotnet(dir, dryRun);
            break;
        case 'kotlin':
            publishKotlin(dryRun);
            break;
        default:
            throw new Error(`Unknown platform '${args.platform}', expected web, dotnet or kotlin`);
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
    main();
}
