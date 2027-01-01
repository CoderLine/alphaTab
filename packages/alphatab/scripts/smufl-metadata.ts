import fs from 'node:fs';
import path from 'node:path';
import { EngravingSettings } from '@coderline/alphatab/EngravingSettings';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { SmuflMetadata } from '@coderline/alphatab/SmuflMetadata';

const input = process.argv[2];
// a .json file, and .ts files with a section between `begin …_alphatab_metadata` and `end …_alphatab_metadata`
const outputs = process.argv.slice(3);

const metadata: SmuflMetadata = JSON.parse(await fs.promises.readFile(input, 'utf-8'));

const outputMetadata:SmuflMetadata = {
    engravingDefaults: metadata.engravingDefaults,
    glyphBBoxes: {} as SmuflMetadata['glyphBBoxes'],
    glyphsWithAnchors: {} as SmuflMetadata['glyphsWithAnchors']
};

const alphaTabUsedGlyphs = new Set<string>();
for(const [_,name] of Object.entries(MusicFontSymbol).filter(e => typeof e[1] === "string")) {
    alphaTabUsedGlyphs.add(name.toString().toLowerCase());
}

for(const [k,_] of EngravingSettings.smuflNameToGlyphNameMapping) {
    alphaTabUsedGlyphs.add(k.toLowerCase());
}

for(const name of Object.keys(metadata.glyphBBoxes!)) {
    if(alphaTabUsedGlyphs.has(name.toLowerCase())) {
        const alphaTabName = EngravingSettings.smuflNameToGlyphNameMapping.has(name) ? EngravingSettings.smuflNameToGlyphNameMapping.get(name)! : name;
        outputMetadata.glyphBBoxes![alphaTabName] = metadata.glyphBBoxes![name];
    }
}

for(const name of Object.keys(metadata.glyphsWithAnchors)) {
    if(alphaTabUsedGlyphs.has(name.toLowerCase())) {
        const alphaTabName = EngravingSettings.smuflNameToGlyphNameMapping.has(name) ? EngravingSettings.smuflNameToGlyphNameMapping.get(name)! : name;
        outputMetadata.glyphsWithAnchors[alphaTabName] = metadata.glyphsWithAnchors[name];
    }
}

const json = JSON.stringify(outputMetadata, null, 4);
for (const output of outputs) {
    if (path.extname(output) === '.ts') {
        const source = await fs.promises.readFile(output, 'utf-8');
        const code = json
            .replaceAll(/"(\w+)":/g, '$1:')
            // a glyph takes one line
            .replaceAll(/\[[^\]]+\]/g, list => list.replaceAll(/\s+/g, ' ').replace('[ ', '[').replace(' ]', ']'))
            .replaceAll(/\{[^{}]+\]\s+\}/g, glyph => glyph.replaceAll(/\s+/g, ' '));
        await fs.promises.writeFile(
            output,
            source.replace(
                /^( +)\/\/ begin (\w+_alphatab_metadata)\n.*?\/\/ end \2/ms,
                (_match, indent, name) =>
                    `${indent}// begin ${name}\n${indent}${code.replaceAll('\n', `\n${indent}`)};\n${indent}// end ${name}`
            )
        );
    } else {
        await fs.promises.writeFile(output, json);
    }
}
