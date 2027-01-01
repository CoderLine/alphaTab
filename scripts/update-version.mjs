import fs from 'node:fs';
import url from 'node:url';
import path from 'node:path';

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));

const rootPkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf-8'));
const currentNpmVersion = rootPkg.version.match(/([0-9]+\.[0-9]+\.[0-9]+)/)[0];

const npmPackageJsonFilePaths = [path.resolve(__dirname, '../package.json')];
for (const entry of fs.readdirSync(path.resolve(__dirname, '../packages/'), { withFileTypes: true })) {
    if (entry.isDirectory()) {
        const packageJsonFilePath = path.resolve(__dirname, `../packages/${entry.name}/package.json`);
        if (fs.existsSync(packageJsonFilePath)) {
            npmPackageJsonFilePaths.push(packageJsonFilePath);
        }
    }
}

const workspacePackageNames = new Set(
    npmPackageJsonFilePaths.map(p => JSON.parse(fs.readFileSync(p, 'utf-8')).name)
);

function updateNpmVersion(packageJsonFilePath) {
    let version = currentNpmVersion;
    if (process.argv.length === 4) {
        // node update-version.js alpha 37
        // -> "version": "1.0.0-alpha37",
        version = `${version}-${process.argv[2]}.${process.argv[3]}`;
    }

    console.log(`NPM Path: ${packageJsonFilePath}`);
    console.log(`Updating version to ${version}`);

    let packageJson = fs.readFileSync(packageJsonFilePath, 'utf-8');
    packageJson = packageJson
        .replace(/"version": "[^"]+"/, `"version": "${version}"`)
        .replaceAll(/"([^"]+)": "\^[^"]+"/g, (dependency, name) =>
            workspacePackageNames.has(name) ? `"${name}": "^${version}"` : dependency
        );
    fs.writeFileSync(packageJsonFilePath, packageJson);
}

function updateCSharpVersion(propsPath) {
    let version = currentNpmVersion;
    let assemblyVersion = version;

    if (process.argv.length === 4) {
        // node update-version.js alpha 37
        // -> <Version>1.0.0-alpha37</Version>
        // -> <AssemblyVersion>1.0.0.37</AssemblyVersion>
        // -> <FileVersion>1.0.0.37</FileVersion>
        version = `${version}-${process.argv[2]}.${process.argv[3]}`;
        assemblyVersion = `${assemblyVersion}.${process.argv[3]}`;
    } else if (process.argv.length === 3) {
        // node update-version.js 37
        // -> <Version>1.0.0</Version>
        // -> <AssemblyVersion>1.0.0.37</AssemblyVersion>
        // -> <FileVersion>1.0.0.37</FileVersion>
        assemblyVersion = `${assemblyVersion}.${process.argv[2]}`;
    } else {
        // node update-version.js
        // -> <Version>1.0.0</Version>
        // -> <AssemblyVersion>1.0.0.0</AssemblyVersion>
        // -> <FileVersion>1.0.0.0</FileVersion>
        assemblyVersion = `${assemblyVersion}.0`;
    }

    console.log(`Props Path: ${propsPath}`);
    console.log(`  Updating Version to ${version}`);
    console.log(`  Updating AssemblyVersion to ${assemblyVersion}`);

    let propsSource = fs.readFileSync(propsPath, 'utf-8');
    propsSource = propsSource.replace(/<Version>[^<]+<\//g, `<Version>${version}</`);
    propsSource = propsSource.replace(/<AssemblyVersion>[^<]+<\//g, `<AssemblyVersion>${assemblyVersion}</`);

    fs.writeFileSync(propsPath, propsSource);
}

function updateKotlinVersion(buildFile) {
    let version = currentNpmVersion;
    if (process.argv.length === 4) {
        // node update-version.js alpha 37
        // -> version = "1.3.1-SNAPSHOT"
        version = `${version}-SNAPSHOT`;
    } else if (process.argv.length === 3) {
        // node update-version.js 37
        // -> version = "1.3.1"
    } else {
        // node update-version.js
        // -> version = "1.3.1-SNAPSHOT"
        version = `${version}-SNAPSHOT`;
    }

    console.log(`Kotlin Path: ${buildFile}`);
    console.log(`  Updating Version to ${version}`);

    let propsSource = fs.readFileSync(buildFile, 'utf-8');
    propsSource = propsSource.replace(/libVersion\s*= \".*/g, `libVersion = "${version}"`);
    fs.writeFileSync(buildFile, propsSource);
}

function updatePythonVersion(pyprojectPath) {
    let version = currentNpmVersion;
    if (process.argv.length === 4) {
        // node update-version.js alpha 37
        // -> version = "1.0.0a37", the spelling of PyPI for 1.0.0-alpha.37
        version = `${version}${process.argv[2].replace('alpha', 'a')}${process.argv[3]}`;
    } else if (process.argv.length !== 3) {
        // node update-version.js
        // -> version = "1.0.0.dev0"
        version = `${version}.dev0`;
    }

    console.log(`Python Path: ${pyprojectPath}`);
    console.log(`  Updating Version to ${version}`);

    let pyproject = fs.readFileSync(pyprojectPath, 'utf-8');
    pyproject = pyproject
        .replace(/^version = "[^"]+"/m, `version = "${version}"`)
        // our packages are published together and need each other in the same version
        .replaceAll(/"(alphatab[a-z-]*)==[^"]+"/g, `"$1==${version}"`);
    fs.writeFileSync(pyprojectPath, pyproject);
}

for (const packageJsonFilePath of npmPackageJsonFilePaths) {
    updateNpmVersion(packageJsonFilePath);
}

updateCSharpVersion(path.resolve(__dirname, '../packages/csharp/src/Directory.Build.props'));
updateKotlinVersion(path.resolve(__dirname, '../packages/kotlin/src/build.gradle.kts'));
for (const name of ['alphatab', 'alphatab-soundfont', 'alphatab-qt']) {
    updatePythonVersion(path.resolve(__dirname, `../packages/python/${name}/pyproject.toml`));
}

console.log('Done updating versions.');
