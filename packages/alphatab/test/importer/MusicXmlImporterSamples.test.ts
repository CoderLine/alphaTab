import { MusicXmlImporterTestHelper } from 'test/importer/MusicXmlImporterTestHelper';
import { describe, it } from 'vitest';

describe('MusicXmlImporterSamplesTests', () => {
    it('BeetAnGeSample', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/BeetAnGeSample.xml',
            true,
            true
        );
    });

    it('Binchois', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/Binchois.xml',
            true,
            true
        );
    });

    it('BrahWiMeSample', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/BrahWiMeSample.xml',
            true,
            true
        );
    });

    it('BrookeWestSample', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/BrookeWestSample.xml',
            true,
            true
        );
    });

    it('Chant', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/Chant.xml',
            true,
            true
        );
    });

    it('DebuMandSample', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/DebuMandSample.xml',
            true,
            true
        );
    });

    it('Dichterliebe01', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/Dichterliebe01.xml',
            true,
            true
        );
    });

    it('Echigo', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/Echigo.xml',
            true,
            true
        );
    });

    it('FaurReveSample', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/FaurReveSample.xml',
            true,
            true
        );
    });

    it('MahlFaGe4Sample', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/MahlFaGe4Sample.xml',
            true,
            true
        );
    });

    it('MozaChloSample', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/MozaChloSample.xml',
            true,
            true
        );
    });

    it('MozartPianoSonata', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/MozartPianoSonata.xml',
            true,
            true
        );
    });

    it('MozartTrio', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/MozartTrio.xml',
            true,
            true
        );
    });

    it('MozaVeilSample', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/MozaVeilSample.xml',
            true,
            true
        );
    });

    it('Saltarello', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/Saltarello.xml',
            true,
            true
        );
    });

    it('SchbAvMaSample', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/SchbAvMaSample.xml',
            true,
            true
        );
    });

    it('Telemann', async () => {
        await MusicXmlImporterTestHelper.testReferenceFile(
            'test-data/musicxml-samples/Telemann.xml',
            true,
            true
        );
    });
});
