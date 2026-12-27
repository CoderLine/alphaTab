import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    type ScoreDocumentAdapter,
    type ScoreDocumentState,
    type ScoreSample,
    useScoreDocument
} from '../src/editor/use-score-document';

const scrollElement = { scrollTo: vi.fn(), scrollBy: vi.fn() };
const controls = {
    loadTex: vi.fn(),
    loadSource: vi.fn(async () => {}),
    closeScore: vi.fn()
};
let player = { renderedTracks: [] as { index: number }[], tracks: [] as { index: number }[] };

vi.mock('@coderline/alphatab-react', () => ({ useAlphaTabElements: () => ({ scrollElement }) }));
vi.mock('../src/player/PlayerProvider', () => ({
    usePlayerControls: () => controls,
    usePlayerSelector: (select: (state: typeof player) => unknown) => select(player)
}));

const tex = (id: string): ScoreSample => ({ id, fileName: `${id}.alphatex`, color: 'red', source: { tex: '3.3.4' } });

const adapter: ScoreDocumentAdapter = {
    findSample: tex,
    defaultSampleId: 'riff'
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('useScoreDocument', () => {
    let root: Root;
    let state: ScoreDocumentState;

    const Probe = () => {
        state = useScoreDocument(adapter);
        return null;
    };
    const update = () => act(async () => root.render(<Probe />));
    const finishRender = () => {
        player = { renderedTracks: [{ index: 0 }], tracks: [{ index: 0 }] };
        return update();
    };
    /** Changes the text and waits until it is parsed. */
    const type = async (text: string) => {
        await act(async () => state.setText(text));
        await act(async () => vi.advanceTimersByTimeAsync(300));
    };

    beforeEach(async () => {
        vi.useFakeTimers();
        controls.loadTex.mockReturnValue({ rendered: true, diagnostics: [] });
        root = createRoot(document.createElement('div'));
        await update();
        // The page reopens the document of the previous test.
        await act(async () => state.openSample(tex('riff')));
        await finishRender();
        vi.clearAllMocks();
    });

    afterEach(() => {
        act(() => root.unmount());
        player = { renderedTracks: [], tracks: [] };
        vi.useRealTimers();
    });

    it('scrolls another score to its beginning, once it is rendered', async () => {
        await act(async () => state.openSample(tex('other')));
        expect(scrollElement.scrollTo).not.toHaveBeenCalled();
        await finishRender();
        expect(scrollElement.scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);
        await act(async () => state.openFile(new File(['3.3.4'], 'file.alphatex')));
        await finishRender();
        expect(scrollElement.scrollTo).toHaveBeenCalledTimes(2);
    });

    it('keeps the scroll position when the same score is rendered again', async () => {
        await finishRender();
        await type('3.3.4 5.3.4');
        await finishRender();
        await act(async () => state.reload());
        await finishRender();
        expect(controls.loadTex).toHaveBeenCalledTimes(2);
        expect(scrollElement.scrollTo).not.toHaveBeenCalled();
    });

    it('closes the score of the previous file when a file cannot be read', async () => {
        controls.loadTex.mockReturnValue({ rendered: false, diagnostics: [] });
        await act(async () => state.openFile(new File(['x'], 'broken.alphatex')));
        expect(controls.closeScore).toHaveBeenCalledTimes(1);

        controls.loadSource.mockRejectedValueOnce(new Error('no importer'));
        await act(async () => state.openFile(new File(['x'], 'broken.gp5')));
        expect(controls.closeScore).toHaveBeenCalledTimes(2);
        expect(state).toMatchObject({ loadError: 'no importer', document: { fileName: 'broken.gp5' } });
    });

    it('keeps the score opened after a file which fails late', async () => {
        let fail = (_: Error) => {};
        controls.loadSource.mockReturnValueOnce(
            new Promise<void>((_, reject) => {
                fail = reject;
            })
        );
        await act(async () => state.openFile(new File(['x'], 'slow.gp5')));
        await act(async () => state.openSample(tex('other')));
        await act(async () => fail(new Error('offline')));
        expect(controls.closeScore).not.toHaveBeenCalled();
        expect(state).toMatchObject({ loadError: null, document: { fileName: 'other.alphatex' } });
    });

    it('keeps the last valid score while the text has errors', async () => {
        controls.loadTex.mockReturnValue({ rendered: false, diagnostics: [] });
        await type('3.3.4 {');
        await type('3.3.4 {v');
        expect(state.texResult).toMatchObject({ rendered: false, text: '3.3.4 {v' });
        controls.loadTex.mockReturnValue({ rendered: true, diagnostics: [] });
        await type('3.3.4 {v}');
        expect(controls.loadTex).toHaveBeenLastCalledWith(
            '3.3.4 {v}',
            expect.objectContaining({ reuseViewport: true })
        );
        expect(controls.closeScore).not.toHaveBeenCalled();
    });
});
