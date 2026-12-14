import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findTarball, nugetPackageId, orderNupkgs } from './publish.mts';

describe('findTarball', () => {
    const files = [
        'coderline-alphatab-1.10.0-alpha.42.tgz',
        'coderline-alphatab-vite-1.10.0-alpha.42.tgz',
        'coderline-alphatab-language-server-1.10.0-alpha.42.tgz',
        'coderline-alphatab-react-1.10.0-alpha.42.tgz'
    ];

    it('tells a package from the packages its name prefixes', () => {
        assert.deepEqual(findTarball(files, '@coderline/alphatab'), {
            file: 'coderline-alphatab-1.10.0-alpha.42.tgz',
            version: '1.10.0-alpha.42'
        });
        assert.deepEqual(findTarball(files, '@coderline/alphatab-vite'), {
            file: 'coderline-alphatab-vite-1.10.0-alpha.42.tgz',
            version: '1.10.0-alpha.42'
        });
    });

    it('a missing tarball fails', () => {
        assert.throws(() => findTarball(files, '@coderline/alphatab-monaco'), /found 0/);
    });
});

describe('nupkgs', () => {
    const all = [
        'AlphaTab.Maui.1.10.0.nupkg',
        'AlphaTab.Windows.1.10.0.nupkg',
        'AlphaTab.Windows.1.10.0.snupkg',
        'AlphaTab.1.10.0.nupkg',
        'AlphaTab.1.10.0.snupkg',
        'AlphaTab.SoundFont.1.10.0.nupkg',
        'AlphaTab.Avalonia.1.10.0.nupkg'
    ];

    it('the package id ends before the version', () => {
        assert.equal(nugetPackageId('AlphaTab.Windows.1.10.0-alpha.42.nupkg'), 'AlphaTab.Windows');
        assert.equal(nugetPackageId('AlphaTab.1.10.0.nupkg'), 'AlphaTab');
        assert.equal(nugetPackageId('AlphaTab.SoundFont.1.10.0.nupkg'), 'AlphaTab.SoundFont');
    });

    it('the dependencies are pushed first', () => {
        assert.deepEqual(orderNupkgs(all), [
            'AlphaTab.1.10.0.nupkg',
            'AlphaTab.SoundFont.1.10.0.nupkg',
            'AlphaTab.Windows.1.10.0.nupkg',
            'AlphaTab.Avalonia.1.10.0.nupkg',
            'AlphaTab.Maui.1.10.0.nupkg'
        ]);
    });

    it('every package is required', () => {
        assert.throws(() => orderNupkgs(all.filter(f => !f.startsWith('AlphaTab.Maui'))), /AlphaTab\.Maui/);
    });

    it('an unknown package fails', () => {
        assert.throws(() => orderNupkgs([...all, 'AlphaTab.Other.1.10.0.nupkg']), /Unexpected/);
    });
});
