import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { type AlphaTabSource, AlphaTabSourceKind } from '@coderline/alphatab/AlphaTabSource';
import { AlphaTabState } from '@coderline/alphatab/AlphaTabState';
import { Environment } from '@coderline/alphatab/Environment';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { AlphaTexImporter } from '@coderline/alphatab/importer/AlphaTexImporter';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { Logger } from '@coderline/alphatab/Logger';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import type { IBeatVisibilityChecker } from '@coderline/alphatab/midi/BeatTickLookup';
import type { MidiEventType } from '@coderline/alphatab/midi/MidiEvent';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import {
    type MidiTickLookup,
    type MidiTickLookupFindBeatResult,
    MidiTickLookupFindBeatResultCursorMode
} from '@coderline/alphatab/midi/MidiTickLookup';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import type { Note } from '@coderline/alphatab/model/Note';
import type { Score } from '@coderline/alphatab/model/Score';
import type { Track } from '@coderline/alphatab/model/Track';
import type { PlaybackHighlightChangeEventArgs } from '@coderline/alphatab/PlaybackHighlightChangeEventArgs';
import { PlayerMode, ScrollMode } from '@coderline/alphatab/PlayerSettings';
import { AlphaTabSurface, type SurfacePointerEventArgs } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import {
    type ICursorPlacement,
    NonAnimatingCursorPlacement,
    ToNextBeatAnimatingCursorPlacement
} from '@coderline/alphatab/platform/hosted/CursorPlacement';
import type { IPlatformFacade } from '@coderline/alphatab/platform/IPlatformFacade';
import { ResizeEventArgs } from '@coderline/alphatab/ResizeEventArgs';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { IScoreRenderer, RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { ScoreRendererWrapper } from '@coderline/alphatab/rendering/ScoreRendererWrapper';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import type { BoundsLookup } from '@coderline/alphatab/rendering/utils/BoundsLookup';
import type { MasterBarBounds } from '@coderline/alphatab/rendering/utils/MasterBarBounds';
import type { StaffSystemBounds } from '@coderline/alphatab/rendering/utils/StaffSystemBounds';
import {
    HorizontalContinuousScrollHandler,
    HorizontalOffScreenScrollHandler,
    HorizontalSmoothScrollHandler,
    type IScrollHandler,
    VerticalContinuousScrollHandler,
    VerticalOffScreenScrollHandler,
    VerticalSmoothScrollHandler
} from '@coderline/alphatab/ScrollHandlers';
import type { Settings } from '@coderline/alphatab/Settings';
import { ActiveBeatsChangedEventArgs } from '@coderline/alphatab/synth/ActiveBeatsChangedEventArgs';
import { AlphaSynthWrapper } from '@coderline/alphatab/synth/AlphaSynthWrapper';
import type { BackingTrackSyncPoint, IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import {
    AudioExportOptions,
    type IAudioExporter,
    type IAudioExporterWorker
} from '@coderline/alphatab/synth/IAudioExporter';
import type { ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import type { MidiEventsPlayedEventArgs } from '@coderline/alphatab/synth/MidiEventsPlayedEventArgs';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import type { PlaybackRangeChangedEventArgs } from '@coderline/alphatab/synth/PlaybackRangeChangedEventArgs';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import type { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';

/**
 * @internal
 * @record
 */
interface SelectionInfo {
    beat: Beat;
    bounds?: BeatBounds;
}

/**
 * @internal
 */
class BoundsLookupVisibilityChecker implements IBeatVisibilityChecker {
    public bounds: BoundsLookup | null = null;

    public isVisible(beat: Beat): boolean {
        const bounds = this.bounds;
        if (!bounds) {
            return false;
        }

        return bounds.findBeat(beat) !== null;
    }
}

/**
 * The logic behind the API object, which forwards its members to this engine and documents them. The engine talks
 * to its platform through {@link IPlatformFacade} and to its view through {@link surface}, which hosts attach to.
 * @internal
 */
export class AlphaTabEngine {
    private _startTime: number = 0;
    private _trackIndexes: number[] | null = null;
    private _trackIndexLookup: Set<number> | null = null;
    private readonly _beatVisibilityChecker = new BoundsLookupVisibilityChecker();
    private _isDestroyed: boolean = false;
    private _score: Score | null = null;
    private _tracks: Track[] = [];
    private _actualPlayerMode: PlayerMode = PlayerMode.Disabled;
    /** The resolved player mode whose preset the switches of {@link player} started from. */
    private _switchPresetMode: PlayerMode = PlayerMode.Disabled;
    private _useSyncPoints: boolean = true;
    private readonly _player: AlphaSynthWrapper;
    private _renderer!: ScoreRendererWrapper;

    private _defaultScrollHandler?: IScrollHandler;
    private _defaultCursorPlacement: ICursorPlacement | null = null;
    private _customCursorPlacement: ICursorPlacement | null = null;
    /** Whether the renderer was asked to lay out while the surface was visible, so at a real width. */
    private _hasRenderedWhileVisible: boolean = false;

    public get midiTickShift() {
        return this._player.midiTickShift;
    }

    public get actualPlayerMode(): PlayerMode {
        return this._actualPlayerMode;
    }

    /**
     * The services of the platform this engine runs on.
     */
    public readonly platform: IPlatformFacade;

    /**
     * The view of this engine, which hosts attach to: the rendered partials, the cursors and the input.
     */
    public readonly surface: AlphaTabSurface;

    public get renderer(): IScoreRenderer {
        return this._renderer;
    }

    public get score(): Score | null {
        return this._score;
    }

    public settings: Settings;

    public get tracks(): Track[] {
        return this._tracks;
    }

    public constructor(platform: IPlatformFacade, settings: Settings) {
        this.platform = platform;
        this.settings = settings;
        this.surface = new AlphaTabSurface(
            () => platform.now(),
            result => platform.discardRenderResult(result)
        );

        this.activeBeatsChanged = new EventEmitterOfT<ActiveBeatsChangedEventArgs>(() => {
            const currentBeat = this._currentBeat;
            if (this._player.state === PlayerState.Playing && currentBeat) {
                return new ActiveBeatsChangedEventArgs(currentBeat.beatLookup.highlightedBeats.map(h => h.beat));
            }
            return null;
        });
        this.playedBeatChanged = new EventEmitterOfT<Beat>(() => {
            const currentBeat = this._currentBeat;
            if (this._player.state === PlayerState.Playing && currentBeat) {
                return currentBeat.beat;
            }
            return null;
        });
        this.scoreLoaded = new EventEmitterOfT<Score>(() => {
            if (this._score) {
                return this._score;
            }
            return null;
        });

        this.midiLoaded = new EventEmitterOfT<PositionChangedEventArgs>(() => {
            return this._player.loadedMidiInfo ?? null;
        });

        this._player = new AlphaSynthWrapper();
        this.state = AlphaTabState.create(this);
        // before initialize: platforms can subscribe to every event, the player events of the wrapper included
        this._setupPlayerWrapper();
    }

    /**
     * The observable state of this engine. It subscribes to the events first, so every other handler reads the
     * state of the event it handles.
     */
    public readonly state: AlphaTabState;

    /**
     * Initializes the platform with this engine and sets up rendering, input handling and the player. Called once
     * by the API object after it exposes the events of this engine, because the platform subscribes to them.
     */
    public start(): void {
        this.platform.initialize(this);
        Logger.logLevel = this.settings.core.logLevel;

        this.settings.handleBackwardsCompatibility();

        Environment.printEnvironmentInfo(false);

        const surface = this.surface;
        this._renderer = new ScoreRendererWrapper();
        this._renderer.renderScale = surface.renderScale;
        this._setRendererInstance(
            this._useWorkerRenderer() ? this.platform.createWorkerRenderer() : new ScoreRenderer(this.settings)
        );
        surface.requestRenderResult = resultId => this._renderer.renderResult(resultId);
        surface.renderScaleChanged.on(() => {
            this._renderer.renderScale = surface.renderScale;
        });
        surface.renderSurface.lazyLoading = this.settings.core.enableLazyLoading;

        surface.rootResized.on(
            this.platform.throttle(() => {
                if (this._isDestroyed) {
                    return;
                }
                if (surface.rootWidth !== this._renderer.width) {
                    this.triggerResize();
                }
            }, this.platform.resizeThrottle)
        );
        const initialResizeEventInfo: ResizeEventArgs = new ResizeEventArgs();
        initialResizeEventInfo.oldWidth = this._renderer.width;
        initialResizeEventInfo.newWidth = surface.rootWidth | 0;
        initialResizeEventInfo.settings = this.settings;
        this._onResize(initialResizeEventInfo);
        this._setupRenderResultDelivery();
        if (this.settings.player.playerMode !== PlayerMode.Disabled) {
            this._setupOrDestroyPlayer();
        }
        this._setupClickHandling();
        // delay rendering to allow ui to hook up with events first.
        this.platform.beginInvoke(() => {
            if (this._isDestroyed) {
                return;
            }
            surface.whenVisible(() => this._initialRender());
        });
    }

    /**
     * Applies the results of the renderer to the surface on the UI thread, in the order the renderer produced them.
     * The handlers come before any other handler of the renderer events.
     */
    private _setupRenderResultDelivery(): void {
        const renderer = this._renderer;
        const model = this.surface.renderSurface;
        renderer.preRender.on(resize => {
            const sessionId = renderer.renderSessionId;
            this._onUi(() => {
                this._startTime = Date.now();
                model.lazyLoading = this.settings.core.enableLazyLoading;
                model.beginLayout(sessionId);
                this._onRenderStarted(resize);
            });
        });
        renderer.partialLayoutFinished.on(result => {
            this._onUi(() => {
                if (result.width > 0 || result.height > 0) {
                    model.add(result, result.renderSessionId);
                }
            });
        });
        renderer.partialRenderFinished.on(result => {
            this._onUi(() => {
                model.fill(result, result.renderSessionId, result.renderScale);
            });
        });
        renderer.renderFinished.on(result => {
            this._onUi(() => {
                this._onRenderFinished(result);
                model.endLayout(result.renderSessionId, result.totalWidth, result.totalHeight);
            });
        });
        renderer.postRenderFinished.on(() => {
            this._onUi(() => {
                const duration: number = Date.now() - this._startTime;
                Logger.debug('rendering', `Rendering completed in ${duration}ms`);
                this._onPostRenderFinished();
            });
        });
        renderer.error.on(e => {
            this._onUi(() => this.onError(e));
        });
    }

    /**
     * Runs `action` now on the UI thread, otherwise posts it there in order.
     */
    private _onUi(action: () => void): void {
        if (this.platform.isUiThread) {
            action();
        } else {
            this.platform.postToUi(action);
        }
    }

    /**
     * The first render once the surface is visible: the platform's own source if it has one, otherwise the loaded
     * score unless it was already laid out at a visible size.
     */
    private _initialRender(): void {
        if (this._isDestroyed) {
            return;
        }
        // rendering was possibly delayed due to invisible element
        // in this case we need the correct width for autosize
        this._renderer.width = this.surface.rootWidth;
        this._renderer.updateSettings(this.settings);
        const initial = this.platform.initialSource();
        if (initial) {
            const trackIndexes = initial.trackIndexes;
            this.loadSource(initial.source, _ => trackIndexes);
        } else if (this.score && !this._hasRenderedWhileVisible) {
            this.render();
        }
    }

    private _useWorkerRenderer(): boolean {
        return (
            this.settings.core.useWorkers &&
            this.platform.areWorkersSupported &&
            Environment.getRenderEngineFactory(this.settings.core.engine).supportsWorkers
        );
    }

    /**
     * Renders with `instance`. Render requests of a renderer on the UI thread are collected and sent once per turn,
     * so no partial renders run inside the layout pass of a host.
     */
    private _setRendererInstance(instance: IScoreRenderer): void {
        this._renderer.instance = instance;
        this.surface.requestScheduler =
            instance instanceof ScoreRenderer ? flush => this.platform.beginInvoke(flush) : null;
    }

    private _setupPlayerWrapper() {
        const player = this._player;
        player.ready.on(() => {
            this.loadMidiForScore();
        });
        player.readyForPlayback.on(() => {
            this._onPlayerReady();
            if (this.tracks) {
                for (const track of this.tracks) {
                    const volume: number = track.playbackInfo.volume / 16;
                    player.setChannelVolume(track.playbackInfo.primaryChannel, volume);
                    player.setChannelVolume(track.playbackInfo.secondaryChannel, volume);
                }
            }
        });
        player.soundFontLoaded.on(this._onSoundFontLoaded.bind(this));
        player.soundFontLoadFailed.on(e => {
            this.onError(e);
        });
        player.midiLoaded.on(this._onMidiLoaded.bind(this));
        player.midiLoadFailed.on(e => {
            this.onError(e);
        });
        player.stateChanged.on(this._onPlayerStateChanged.bind(this));
        player.positionChanged.on(this._onPlayerPositionChanged.bind(this));
        player.midiEventsPlayed.on(this._onMidiEventsPlayed.bind(this));
        player.playbackRangeChanged.on(this._onPlaybackRangeChanged.bind(this));
        player.finished.on(this._onPlayerFinished.bind(this));
    }

    public destroy(): void {
        this._isDestroyed = true;
        this._loadGeneration++;
        this._player.destroy();
        this.platform.destroy();
        this.surface.destroy();
        this._renderer.destroy();

        this._score = null;
        this._tracks = [];
        this._trackIndexes = null;
        this._trackIndexLookup = null;
        this._tickCache = null;
        this._beatVisibilityChecker.bounds = null;
        this._currentBeat = null;
        this._currentBeatBounds = null;
        this._previousCursorCache = null;
        this._selectionStart = undefined;
        this._selectionEnd = undefined;
    }

    public updateSettings(): void {
        this.settings.handleBackwardsCompatibility();

        const score = this.score;
        if (score) {
            ModelUtils.applyPitchOffsets(this.settings, score);
        }

        this._updateRenderer();

        this._renderer.updateSettings(this.settings);
        this._setupOrDestroyPlayer();

        this._onSettingsUpdated();
    }

    public applySettings(change: (settings: Settings) => void): void {
        change(this.settings);
        this.updateSettings();
        if (this.score) {
            this.render();
        }
    }

    private _updateRenderer() {
        const renderer = this._renderer;
        if (this._useWorkerRenderer()) {
            // switch from non-worker to worker renderer
            if (renderer.instance instanceof ScoreRenderer) {
                renderer.destroy();
                this._setRendererInstance(this.platform.createWorkerRenderer());
            }
        } else {
            // switch from worker to non-worker renderer
            if (!(renderer.instance instanceof ScoreRenderer)) {
                renderer.destroy();
                this._setRendererInstance(new ScoreRenderer(this.settings));
            }
        }
    }

    /**
     * Counts the requests that change the displayed score: a load or alphaTex starting, or another score rendered.
     * A load applies its result only while the generation is still the one it started under.
     */
    private _loadGeneration: number = 0;
    private _pendingLoadGeneration: number = -1;

    /**
     * The generation of the newest request that changes the displayed score.
     */
    public get loadGeneration(): number {
        return this._loadGeneration;
    }

    /**
     * Whether a load started by {@link load} or {@link loadSource} has not completed and no newer request
     * superseded it.
     */
    public get isLoadPending(): boolean {
        return this._pendingLoadGeneration === this._loadGeneration;
    }

    public load(scoreData: unknown, trackIndexes?: number[]): boolean {
        try {
            return this._load(scoreData, _ => trackIndexes);
        } catch (e) {
            this.onError(e as Error);
            return false;
        }
    }

    /**
     * Loads `source` like {@link load} or {@link tex}; the tracks to render are resolved once the score is loaded.
     * Errors reach the error event. Does nothing once the engine is destroyed.
     * @returns false if the platform does not support the source, and nothing was started.
     */
    public loadSource(source: AlphaTabSource, resolveTracks: (score: Score) => number[] | undefined): boolean {
        if (this._isDestroyed) {
            return true;
        }
        let data: unknown;
        switch (source.kind) {
            case AlphaTabSourceKind.Tex:
                this._tex(source.value as string, resolveTracks);
                return true;
            case AlphaTabSourceKind.Asset:
                data = source;
                break;
            default:
                data = source.value;
                break;
        }
        try {
            return this._load(data, resolveTracks);
        } catch (e) {
            this.onError(e as Error);
            return true;
        }
    }

    private _load(scoreData: unknown, resolveTracks: (score: Score) => number[] | undefined): boolean {
        const previousPendingGeneration = this._pendingLoadGeneration;
        this._loadGeneration++;
        const generation = this._loadGeneration;
        this._pendingLoadGeneration = generation;
        try {
            const accepted = this.platform.load(
                scoreData,
                score => {
                    if (generation === this._loadGeneration) {
                        this._pendingLoadGeneration = -1;
                        this._internalRenderTracks(
                            score,
                            this._tracksOf(score, resolveTracks(score)),
                            undefined,
                            false
                        );
                    }
                },
                error => {
                    if (generation === this._loadGeneration) {
                        this._pendingLoadGeneration = -1;
                        this.onError(error);
                    }
                }
            );
            if (!accepted && generation === this._loadGeneration) {
                this._loadGeneration = generation - 1;
                this._pendingLoadGeneration = previousPendingGeneration;
            }
            return accepted;
        } catch (e) {
            if (generation === this._loadGeneration) {
                this._pendingLoadGeneration = -1;
            }
            throw e;
        }
    }

    public renderScore(score: Score, trackIndexes?: number[], renderHints?: RenderHints): void {
        this._internalRenderTracks(score, this._tracksOf(score, trackIndexes), renderHints, true);
    }

    private _tracksOf(score: Score, trackIndexes: number[] | undefined): Track[] {
        const tracks: Track[] = [];
        if (!trackIndexes) {
            if (score.tracks.length > 0) {
                tracks.push(score.tracks[0]);
            }
        } else {
            if (trackIndexes.length === 0) {
                if (score.tracks.length > 0) {
                    tracks.push(score.tracks[0]);
                }
            } else if (trackIndexes.length === 1 && trackIndexes[0] === -1) {
                for (const track of score.tracks) {
                    tracks.push(track);
                }
            } else {
                for (const index of trackIndexes) {
                    if (index >= 0 && index <= score.tracks.length) {
                        tracks.push(score.tracks[index]);
                    }
                }
            }
        }
        return tracks;
    }

    public renderTracks(tracks: Track[], renderHints?: RenderHints): void {
        if (tracks.length > 0) {
            const score: Score = tracks[0].score;
            for (const track of tracks) {
                if (track.score !== score) {
                    this.onError(
                        new AlphaTabError(
                            AlphaTabErrorType.General,
                            'All rendered tracks must belong to the same score.'
                        )
                    );
                    return;
                }
            }
            this._internalRenderTracks(score, tracks, renderHints, true);
        }
    }

    /**
     * @param supersedesLoads Whether displaying another score supersedes pending loads; false for the results of
     * the requests that advanced the load generation themselves.
     */
    private _internalRenderTracks(
        score: Score,
        tracks: Track[],
        renderHints: RenderHints | undefined,
        supersedesLoads: boolean
    ): void {
        ModelUtils.applyPitchOffsets(this.settings, score);
        if (score !== this.score) {
            if (supersedesLoads) {
                this._loadGeneration++;
            }
            this._score = score;
            this._tracks = tracks;
            this._tickCache = null;
            this._trackIndexes = [];
            for (const track of tracks) {
                this._trackIndexes.push(track.index);
            }
            this._trackIndexLookup = new Set<number>(this._trackIndexes);
            let generateMidi = this._onScoreLoaded(score);
            if (generateMidi && !this._canRenderBeforeMidi(score)) {
                this.loadMidiForScore();
                generateMidi = false;
            }
            this.render(renderHints);
            if (generateMidi) {
                this.loadMidiForScore();
            }
        } else {
            this._tracks = tracks;

            this._trackIndexes = [];
            for (const track of tracks) {
                this._trackIndexes.push(track.index);
            }
            this._trackIndexLookup = new Set<number>(this._trackIndexes);

            this.render(renderHints);
        }
    }

    public triggerResize(): void {
        if (!this.surface.isVisible) {
            Logger.warning(
                'Rendering',
                'AlphaTab container was invisible while autosizing, waiting for element to become visible'
            );
            this.surface.whenVisible(this._resizeOnceVisible);
        } else {
            const resizeEventInfo: ResizeEventArgs = new ResizeEventArgs();
            resizeEventInfo.oldWidth = this._renderer.width;
            resizeEventInfo.newWidth = this.surface.rootWidth;
            resizeEventInfo.settings = this.settings;
            this._onResize(resizeEventInfo);
            this._hasRenderedWhileVisible = true;
            this._renderer.updateSettings(this.settings);
            this._renderer.width = this.surface.rootWidth;
            this._renderer.resizeRender();
        }
    }

    /**
     * The one pending wait of {@link triggerResize} for the surface to become visible.
     */
    private readonly _resizeOnceVisible: () => void = () => {
        Logger.debug('Rendering', 'AlphaTab container became visible, doing autosizing');
        this.triggerResize();
    };

    public tex(tex: string, tracks?: number[]): void {
        this._tex(tex, _ => tracks);
    }

    private _tex(tex: string, resolveTracks: (score: Score) => number[] | undefined): void {
        this._loadGeneration++;
        try {
            const parser = new AlphaTexImporter();
            parser.logErrors = true;
            parser.initFromString(tex, this.settings);
            const score: Score = parser.readScore();
            this._internalRenderTracks(score, this._tracksOf(score, resolveTracks(score)), undefined, false);
        } catch (e) {
            this.onError(e as Error);
        }
    }

    public loadSoundFont(data: unknown, append: boolean = false): boolean {
        return this.platform.loadSoundFont(data, append);
    }

    public resetSoundFonts(): void {
        this._player.resetSoundFonts();
    }

    public render(renderHints?: RenderHints): void {
        if (this.platform.canRender) {
            const score = this.score;
            if (this._tickCache && score) {
                this._tickCache.multiBarRestInfo = this._buildMultiBarRestInfo(score);
            }
            // when font is finally loaded, start rendering
            this._hasRenderedWhileVisible = this._hasRenderedWhileVisible || this.surface.isVisible;
            this._renderer.width = this.surface.rootWidth;
            this._renderer.renderScore(this.score, this._trackIndexes, renderHints);
        } else {
            this.platform.canRenderChanged.on(() => this.render(renderHints));
        }
    }

    /**
     * The placement of the cursors in place of the built-in one; `null` uses the built-in placement of
     * `player.enableAnimatedBeatCursor`. While the cursors are shown, the active placement is detached and the new
     * one attached.
     */
    public get cursorPlacement(): ICursorPlacement | null {
        return this._customCursorPlacement;
    }
    public set cursorPlacement(value: ICursorPlacement | null) {
        if (this._customCursorPlacement === value) {
            return;
        }
        const currentPlacement = this._customCursorPlacement ?? this._defaultCursorPlacement;

        this._customCursorPlacement = value;
        const cursors = this.surface.cursors;
        if (cursors.isVisible) {
            currentPlacement?.onDetach(cursors);
            if (value) {
                value.onAttach(cursors);
            } else if (this._defaultCursorPlacement) {
                this._defaultCursorPlacement.onAttach(cursors);
            }
        }
    }

    private _tickCache: MidiTickLookup | null = null;

    public customScrollHandler?: IScrollHandler;

    public get tickCache(): MidiTickLookup | null {
        return this._tickCache;
    }

    public get boundsLookup() {
        return this._renderer.boundsLookup;
    }

    public get player(): IAlphaSynth | null {
        return this._player.instance ? this._player : null;
    }

    public get isReadyForPlayback(): boolean {
        return this._player.isReadyForPlayback;
    }

    public get playerState(): PlayerState {
        return this._player.state;
    }

    public get masterVolume(): number {
        return this._player.masterVolume;
    }
    public set masterVolume(value: number) {
        this._player.masterVolume = value;
    }

    public get metronomeVolume(): number {
        return this._player.metronomeVolume;
    }
    public set metronomeVolume(value: number) {
        this._player.metronomeVolume = value;
    }

    public get countInVolume(): number {
        return this._player.countInVolume;
    }
    public set countInVolume(value: number) {
        this._player.countInVolume = value;
    }

    public get midiEventsPlayedFilter(): MidiEventType[] {
        return this._player.midiEventsPlayedFilter;
    }
    public set midiEventsPlayedFilter(value: MidiEventType[]) {
        this._player.midiEventsPlayedFilter = value;
    }

    public get tickPosition(): number {
        return this._player.tickPosition;
    }
    public set tickPosition(value: number) {
        this._player.tickPosition = value;
    }

    public get timePosition(): number {
        return this._player.timePosition;
    }
    public set timePosition(value: number) {
        this._player.timePosition = value;
    }

    public get endTick(): number {
        return this._player.currentPosition.endTick;
    }

    public get endTime(): number {
        return this._player.currentPosition.endTime;
    }

    public get playbackRange(): PlaybackRange | null {
        return this._player.playbackRange;
    }
    public set playbackRange(value: PlaybackRange | null) {
        this._player.playbackRange = value;
        if (this._tickCache) {
            this._tickCache.playbackRange = value;
        }
        this._updateSelectionCursor(value);
    }

    public get playbackSpeed(): number {
        return this._player.playbackSpeed;
    }
    public set playbackSpeed(value: number) {
        this._player.playbackSpeed = value;
    }

    public get isLooping(): boolean {
        return this._player.isLooping;
    }
    public set isLooping(value: boolean) {
        this._player.isLooping = value;
    }

    private _destroyPlayer(): void {
        this._player.destroy();
        this._previousTick = 0;
        this._destroyCursors();
    }

    public get isSynthesizerEnabled(): boolean {
        const mode = this._resolvePlayerMode();
        return mode === this._switchPresetMode
            ? this._player.isSynthesizerEnabled
            : SynthPlayerFactory.isSynthesizerEnabledByMode(mode);
    }
    public set isSynthesizerEnabled(value: boolean) {
        const mode = this._resolvePlayerMode();
        if (mode !== this._switchPresetMode) {
            this._switchPresetMode = mode;
            this._player.isMediaEnabled = true;
        }
        this._player.isSynthesizerEnabled = value;
    }

    public get synthesizerVolume(): number {
        return this._player.synthesizerVolume;
    }
    public set synthesizerVolume(value: number) {
        this._player.synthesizerVolume = value;
    }

    public get isMediaEnabled(): boolean {
        return this._resolvePlayerMode() === this._switchPresetMode ? this._player.isMediaEnabled : true;
    }
    public set isMediaEnabled(value: boolean) {
        const mode = this._resolvePlayerMode();
        this._player.isMediaEnabled = value;
        if (mode !== this._switchPresetMode) {
            this._switchPresetMode = mode;
            this._player.isSynthesizerEnabled = SynthPlayerFactory.isSynthesizerEnabledByMode(mode);
        }
    }

    public get mediaVolume(): number {
        return this._player.mediaVolume;
    }
    public set mediaVolume(value: number) {
        this._player.mediaVolume = value;
    }

    public get useSyncPoints(): boolean {
        return this._useSyncPoints;
    }
    public set useSyncPoints(value: boolean) {
        if (value === this._useSyncPoints) {
            return;
        }
        this._useSyncPoints = value;
        if (value) {
            this.updateSyncPoints();
        } else if (this.score) {
            this._applySyncPoints([]);
        }
    }

    /**
     * Sets the switches of {@link player} to the preset of `mode` when it differs from the mode they started
     * from, so a switch set before the player exists survives the creation of the player of the same mode.
     */
    private _applySwitchPreset(mode: PlayerMode): void {
        if (mode !== this._switchPresetMode) {
            this._switchPresetMode = mode;
            this._player.isMediaEnabled = true;
            this._player.isSynthesizerEnabled = SynthPlayerFactory.isSynthesizerEnabledByMode(mode);
        }
    }

    /**
     * The player mode the settings resolve to; `EnabledAutomatic` resolves by the backing track of the
     * score and to `EnabledSynthesizer` while no score is loaded.
     */
    private _resolvePlayerMode(): PlayerMode {
        const mode = this.settings.player.playerMode;
        if (mode !== PlayerMode.EnabledAutomatic) {
            return mode;
        }
        return this.score?.backingTrack?.rawAudioFile ? PlayerMode.EnabledBackingTrack : PlayerMode.EnabledSynthesizer;
    }

    /**
     * The media kind of a resolved player mode: 0 none, 1 backing track, 2 external media, -1 no player.
     */
    private _mediaKind(mode: PlayerMode): number {
        switch (mode) {
            case PlayerMode.EnabledSynthesizer:
                return 0;
            case PlayerMode.EnabledBackingTrack:
            case PlayerMode.EnabledBackingTrackWithSynthesizer:
                return 1;
            case PlayerMode.EnabledExternalMedia:
            case PlayerMode.EnabledExternalMediaWithSynthesizer:
                return 2;
            default:
                return -1;
        }
    }

    /**
     *
     * @returns true if a new player was created, false if no player was created (includes destroy & reuse of the current one)
     */
    private _setupOrDestroyPlayer(): boolean {
        if (this.settings.player.playerMode === PlayerMode.EnabledAutomatic && !this.score) {
            return false;
        }
        const mode = this._resolvePlayerMode();

        let newPlayer: IAlphaSynth | null = null;
        if (mode !== this._actualPlayerMode) {
            const kind = this._mediaKind(mode);
            if (kind > 0 && kind === this._mediaKind(this._actualPlayerMode) && this._player.instance) {
                // the same media kind: the preset applies to the player, which keeps position and state
                this._applySwitchPreset(mode);
                this._actualPlayerMode = mode;
                this._updateCursors();
                return false;
            }
            this._destroyPlayer();
            // kept by the wrapper and applied to the new player
            this._applySwitchPreset(mode);
            this._updateCursors();

            switch (mode) {
                case PlayerMode.Disabled:
                    newPlayer = null;
                    break;
                case PlayerMode.EnabledSynthesizer:
                    newPlayer = this.platform.createWorkerPlayer();
                    break;
                case PlayerMode.EnabledBackingTrack:
                case PlayerMode.EnabledBackingTrackWithSynthesizer:
                    newPlayer = this.platform.createBackingTrackPlayer();
                    break;
                case PlayerMode.EnabledExternalMedia:
                case PlayerMode.EnabledExternalMediaWithSynthesizer:
                    newPlayer = this.platform.createExternalMediaPlayer();
                    break;
            }
        } else {
            // no change in player mode, just update song info if needed
            this._updateCursors();
            return false;
        }

        this._actualPlayerMode = mode;
        if (!newPlayer) {
            return false;
        }

        this._player.instance = newPlayer;

        return true;
    }

    public loadMidiForScore(): void {
        if (!this.score) {
            return;
        }

        const score = this.score!;

        Logger.trace('AlphaTab', 'Generating Midi');
        const midiFile: MidiFile = new MidiFile();
        const handler: AlphaSynthMidiFileHandler = new AlphaSynthMidiFileHandler(midiFile);
        const generator: MidiFileGenerator = new MidiFileGenerator(score, this.settings, handler);

        generator.tickLookup.multiBarRestInfo = this._buildMultiBarRestInfo(score);

        // we pass the transposition pitches separately to alphaSynth.
        generator.applyTranspositionPitches = false;

        generator.generate();
        const tickCache = generator.tickLookup;
        tickCache.playbackRange = this.playbackRange;
        // the generation filled the times with its sync points
        const syncPoints: BackingTrackSyncPoint[] = this._useSyncPoints ? generator.syncPoints : [];
        if (!this._useSyncPoints) {
            tickCache.updateSyncPoints(syncPoints);
        }
        this._tickCache = tickCache;

        this._onMidiLoad(midiFile);

        const player = this._player;
        player.midiTickShift = handler.tickShift;
        player.midiTimeShift = tickCache.timeShift;
        player.loadMidiFile(midiFile);
        player.loadBackingTrack(score);
        player.updateSyncPoints(syncPoints);
        player.applyTranspositionPitches(generator.transpositionPitches);
    }

    /**
     * Gives the player and the tick cache the same sync points.
     */
    private _applySyncPoints(syncPoints: BackingTrackSyncPoint[]) {
        this._player.updateSyncPoints(syncPoints);
        this._tickCache?.updateSyncPoints(syncPoints);
    }

    /**
     * The multi-bar rest groups of the displayed bars as the layout of the current settings shows them.
     */
    private _buildMultiBarRestInfo(score: Score): Map<number, number[]> | null {
        const startIndex = ModelUtils.computeFirstDisplayedBarIndex(score, this.settings);
        const endIndex = ModelUtils.computeLastDisplayedBarIndex(score, this.settings, startIndex);
        return ModelUtils.buildMultiBarRestInfo(
            this.tracks,
            startIndex,
            endIndex,
            this.settings.display.layoutMode === LayoutMode.Parchment
        );
    }

    public updateSyncPoints() {
        if (!this.score || !this._useSyncPoints) {
            return;
        }

        this._applySyncPoints(MidiFileGenerator.generateSyncPoints(this.score!));
    }

    public changeTrackVolume(tracks: Track[], volume: number): void {
        for (const track of tracks) {
            this._player.setChannelVolume(track.playbackInfo.primaryChannel, volume);
            this._player.setChannelVolume(track.playbackInfo.secondaryChannel, volume);
        }
    }

    public changeTrackSolo(tracks: Track[], solo: boolean): void {
        for (const track of tracks) {
            this._player.setChannelSolo(track.playbackInfo.primaryChannel, solo);
            this._player.setChannelSolo(track.playbackInfo.secondaryChannel, solo);
        }
    }

    public changeTrackMute(tracks: Track[], mute: boolean): void {
        for (const track of tracks) {
            this._player.setChannelMute(track.playbackInfo.primaryChannel, mute);
            this._player.setChannelMute(track.playbackInfo.secondaryChannel, mute);
        }
    }

    public changeTrackTranspositionPitch(tracks: Track[], semitones: number): void {
        for (const track of tracks) {
            this._player.setChannelTranspositionPitch(track.playbackInfo.primaryChannel, semitones);
            this._player.setChannelTranspositionPitch(track.playbackInfo.secondaryChannel, semitones);
        }
    }

    public play(): boolean {
        return this._player.play();
    }

    public pause(): void {
        this._player.pause();
    }

    public playPause(): void {
        this._player.playPause();
    }

    public stop(): void {
        this._player.stop();
    }

    public playBeat(beat: Beat): void {
        // we generate a new midi file containing only the beat
        const midiFile: MidiFile = new MidiFile();
        const handler: AlphaSynthMidiFileHandler = new AlphaSynthMidiFileHandler(midiFile);
        const generator: MidiFileGenerator = new MidiFileGenerator(
            beat.voice.bar.staff.track.score,
            this.settings,
            handler
        );
        // the player applies the transposition pitches like for the song
        generator.applyTranspositionPitches = false;
        generator.generateSingleBeat(beat);

        this._playOneTime(midiFile);
    }

    public playNote(note: Note): void {
        // we generate a new midi file containing only the beat
        const midiFile: MidiFile = new MidiFile();
        const handler: AlphaSynthMidiFileHandler = new AlphaSynthMidiFileHandler(midiFile);
        const generator: MidiFileGenerator = new MidiFileGenerator(
            note.beat.voice.bar.staff.track.score,
            this.settings,
            handler
        );
        // the player applies the transposition pitches like for the song
        generator.applyTranspositionPitches = false;
        generator.generateSingleNote(note);

        this._playOneTime(midiFile);
    }

    public releaseOneTimeSynthesizer(): void {
        this._player.releaseOneTimeSynthesizer();
    }

    private _oneTimeRelease: (() => void) | null = null;
    private _oneTimeReleaseDelay: number = 0;

    private _playOneTime(midiFile: MidiFile): void {
        this._player.playOneTimeMidiFile(midiFile);
        const timeout = this.settings.player.oneTimeSynthesizerIdleTimeoutInMilliseconds;
        if (timeout < 0) {
            this._oneTimeReleaseDelay = -1;
            return;
        }
        // a release never cuts a sounding one-shot (at most 10 s long)
        const delay = Math.max(timeout, 10000);
        if (!this._oneTimeRelease || this._oneTimeReleaseDelay !== delay) {
            this._oneTimeReleaseDelay = delay;
            this._oneTimeRelease = this.platform.throttle(() => {
                // a throttle armed before a setting change does not release
                if (!this._isDestroyed && this._oneTimeReleaseDelay === delay) {
                    this.releaseOneTimeSynthesizer();
                }
            }, delay);
        }
        this._oneTimeRelease();
    }

    private _previousTick: number = 0;
    private _currentBeat: MidiTickLookupFindBeatResult | null = null;
    private _currentBeatBounds: BeatBounds | null = null;
    private _isInitialBeatCursorUpdate = true;
    private _previousStateForCursor: PlayerState = PlayerState.Paused;
    private _previousCursorCache: BoundsLookup | null = null;

    private _destroyCursors(): void {
        const cursors = this.surface.cursors;
        if (!cursors.isVisible) {
            return;
        }
        const placement = this._customCursorPlacement ?? this._defaultCursorPlacement;
        placement?.onDetach(cursors);
        cursors.hide();
    }

    private _createCursors() {
        const cursors = this.surface.cursors;
        if (cursors.isVisible) {
            return;
        }
        cursors.show();
        const placement = this._customCursorPlacement ?? this._defaultCursorPlacement;
        placement?.onAttach(cursors);
        this._isInitialBeatCursorUpdate = true;

        const currentBeat = this._currentBeat;
        if (currentBeat) {
            this._cursorUpdateBeat(currentBeat, false, this._previousTick > 10, 1, true);
        }
    }

    private _updateCursors() {
        this._updateCursorHandler();
        this._updateScrollHandler();

        const enable = this._hasCursor;
        if (enable) {
            this._createCursors();
        } else {
            this._destroyCursors();
        }
    }

    private _cursorHandlerMode = false;
    private _updateCursorHandler() {
        const currentPlacement = this._defaultCursorPlacement;

        const cursorHandlerMode = this.settings.player.enableAnimatedBeatCursor;
        // no change
        if (currentPlacement !== null && this._cursorHandlerMode === cursorHandlerMode) {
            return;
        }

        if (cursorHandlerMode) {
            this._defaultCursorPlacement = new ToNextBeatAnimatingCursorPlacement();
        } else {
            this._defaultCursorPlacement = new NonAnimatingCursorPlacement();
        }
        this._cursorHandlerMode = cursorHandlerMode;
    }

    private _scrollHandlerMode = ScrollMode.Off;
    private _scrollHandlerVertical = true;
    private _updateScrollHandler() {
        const currentHandler = this._defaultScrollHandler;
        const scrollMode = this.settings.player.scrollMode;
        const isVertical = Environment.getLayoutEngineFactory(this.settings.display.layoutMode).vertical;

        // no change
        if (this._scrollHandlerMode === scrollMode && this._scrollHandlerVertical === isVertical) {
            return;
        }

        // destroy current handler in favor of new one
        if (currentHandler) {
            currentHandler[Symbol.dispose]();
            this.surface.stopScrolling();
        }
        this._scrollHandlerMode = scrollMode;
        this._scrollHandlerVertical = isVertical;

        switch (scrollMode) {
            case ScrollMode.Off:
                this._defaultScrollHandler = undefined;
                break;
            case ScrollMode.Continuous:
                if (isVertical) {
                    this._defaultScrollHandler = new VerticalContinuousScrollHandler(this);
                } else {
                    this._defaultScrollHandler = new HorizontalContinuousScrollHandler(this);
                }
                break;
            case ScrollMode.OffScreen:
                if (isVertical) {
                    this._defaultScrollHandler = new VerticalOffScreenScrollHandler(this);
                } else {
                    this._defaultScrollHandler = new HorizontalOffScreenScrollHandler(this);
                }
                break;

            case ScrollMode.Smooth:
                if (isVertical) {
                    this._defaultScrollHandler = new VerticalSmoothScrollHandler(this);
                } else {
                    this._defaultScrollHandler = new HorizontalSmoothScrollHandler(this);
                }
                break;
        }
    }

    /**
     * updates the cursors to highlight the beat at the specified tick position
     * @param tick
     * @param stop
     * @param shouldScroll whether we should scroll to the bar also while not playing (if scrolling is active);
     * updates during playback always scroll.
     */
    private _cursorUpdateTick(
        tick: number,
        stop: boolean,
        cursorSpeed: number,
        shouldScroll: boolean = false,
        forceUpdate: boolean = false
    ): void {
        this._previousTick = tick;

        const cache: MidiTickLookup | null = this._tickCache;
        if (cache) {
            const beat: MidiTickLookupFindBeatResult | null = cache.findBeatWithChecker(
                this._beatVisibilityChecker,
                tick,
                this._currentBeat
            );
            if (beat) {
                this._cursorUpdateBeat(
                    beat,
                    stop,
                    shouldScroll,
                    cursorSpeed,
                    forceUpdate || this.playerState === PlayerState.Paused
                );
            }
        }
    }

    /**
     * updates the cursors to highlight the specified beat
     */
    private _cursorUpdateBeat(
        lookupResult: MidiTickLookupFindBeatResult,
        stop: boolean,
        shouldScroll: boolean,
        cursorSpeed: number,
        forceUpdate: boolean = false
    ): void {
        const beat: Beat = lookupResult.beat;
        if (!beat) {
            return;
        }
        const cache: BoundsLookup | null = this._renderer.boundsLookup;
        if (!cache) {
            return;
        }
        const previousBeat = this._currentBeat;
        const previousCache: BoundsLookup | null = this._previousCursorCache;
        const previousState: PlayerState | null = this._previousStateForCursor;
        if (
            !forceUpdate &&
            beat === previousBeat?.beat &&
            cache === previousCache &&
            previousState === this._player.state &&
            previousBeat?.start === lookupResult.start
        ) {
            return;
        }

        const beatBoundings: BeatBounds | null = cache.findBeat(beat);
        if (!beatBoundings) {
            return;
        }

        // only if we really found some bounds we remember the beat and cache we used to
        // actually show the cursor
        this._currentBeat = lookupResult;
        this._previousCursorCache = cache;
        this._previousStateForCursor = this._player.state;

        this.platform.beginInvoke(() => {
            this._internalCursorUpdateBeat(
                lookupResult,
                stop,
                cache!,
                beatBoundings!,
                shouldScroll,
                cursorSpeed,
                forceUpdate
            );
        });
    }

    public scrollToCursor() {
        const beatBounds = this._currentBeatBounds;
        if (beatBounds) {
            const handler = this.customScrollHandler ?? this._defaultScrollHandler;
            if (handler) {
                handler.forceScrollTo(beatBounds);
            }
        }
    }

    private _internalCursorUpdateBeat(
        lookupResult: MidiTickLookupFindBeatResult,
        stop: boolean,
        boundsLookup: BoundsLookup,
        beatBoundings: BeatBounds,
        shouldScroll: boolean,
        cursorSpeed: number,
        forceUpdate: boolean
    ) {
        const beat = lookupResult.beat;
        const nextBeat = lookupResult.nextBeat?.beat;
        let duration = lookupResult.duration;
        const beatsToHighlight = lookupResult.beatLookup.highlightedBeats;
        const cursorMode = lookupResult.cursorMode;
        const placement = this._customCursorPlacement ?? this._defaultCursorPlacement!;
        const cursors = this.surface.cursors;
        const hasCursors = cursors.isVisible;

        const barBoundings: MasterBarBounds = beatBoundings.barBounds.masterBarBounds;
        const barBounds: Bounds = barBoundings.visualBounds;

        const previousBeatBounds = this._currentBeatBounds;
        this._currentBeatBounds = beatBoundings;

        if (hasCursors) {
            placement.placeBarCursor(cursors, beatBoundings);
        }

        const isPlayingUpdate = this._player.state === PlayerState.Playing && !stop;

        let nextBeatX: number = beatBoundings.realBounds.x + beatBoundings.realBounds.w;
        let nextBeatBoundings: BeatBounds | null = null;
        // get position of next beat on same system
        if (nextBeat && cursorMode === MidiTickLookupFindBeatResultCursorMode.ToNextBext) {
            // if we are moving within the same bar or to the next bar
            // transition to the next beat, otherwise transition to the end of the bar.
            nextBeatBoundings = boundsLookup.findBeat(nextBeat);
            if (
                nextBeatBoundings &&
                nextBeatBoundings.barBounds.masterBarBounds.staffSystemBounds === barBoundings.staffSystemBounds
            ) {
                nextBeatX = nextBeatBoundings.onNotesX;
            }
        }

        let startBeatX = beatBoundings.onNotesX;
        if (hasCursors) {
            const animationWidth = nextBeatX - beatBoundings.onNotesX;
            const relativePosition = this._previousTick - lookupResult!.start;
            let ratioPosition = lookupResult.tickDuration > 0 ? relativePosition / lookupResult.tickDuration : 0;
            // state got out-of-sync
            if (ratioPosition > 1) {
                ratioPosition = 1;
            }
            startBeatX = beatBoundings.onNotesX + animationWidth * ratioPosition;
            duration -= duration * ratioPosition;

            // respect speed
            duration = duration / cursorSpeed;

            if (isPlayingUpdate) {
                // we do not "reset" the cursor if we are smoothly moving from left to right.
                const jumpCursor =
                    !previousBeatBounds ||
                    forceUpdate ||
                    this._isInitialBeatCursorUpdate ||
                    barBounds.y !== previousBeatBounds.barBounds.masterBarBounds.visualBounds.y ||
                    startBeatX < previousBeatBounds.onNotesX ||
                    barBoundings.index > previousBeatBounds.barBounds.masterBarBounds.index + 1 ||
                    barBounds.h !== previousBeatBounds.barBounds.masterBarBounds.visualBounds.h;

                if (jumpCursor) {
                    placement.placeBeatCursor(cursors, beatBoundings, startBeatX);
                }

                this.platform.beginInvoke(() => {
                    placement.transitionBeatCursor(cursors, beatBoundings, startBeatX, nextBeatX, duration, cursorMode);
                });
            } else {
                duration = 0;
                placement.placeBeatCursor(cursors, beatBoundings, startBeatX);
            }

            this._isInitialBeatCursorUpdate = false;
        } else {
            this._isInitialBeatCursorUpdate = true;
        }

        // if playing, animate the cursor to the next beat
        this.surface.renderSurface.removeHighlights();

        // actively playing? -> animate cursor and highlight items
        let shouldNotifyBeatChange = false;
        if (isPlayingUpdate) {
            if (this.settings.player.enableElementHighlighting) {
                for (const highlight of beatsToHighlight) {
                    const className: string = BeatContainerGlyph.getGroupId(highlight.beat);
                    this.surface.renderSurface.highlight(className, beat.voice.bar.index);
                }
            }

            shouldScroll = !stop;
            shouldNotifyBeatChange = true;
        }

        const handler = this.customScrollHandler ?? this._defaultScrollHandler;
        if (shouldScroll && !this._isBeatMouseDown && handler) {
            handler.onBeatCursorUpdating(
                beatBoundings,
                nextBeatBoundings === null ? undefined : nextBeatBoundings,
                cursorMode,
                startBeatX,
                nextBeatX,
                duration
            );
        }

        // trigger an event for others to indicate which beat/bar is played
        if (shouldNotifyBeatChange) {
            this._onPlayedBeatChanged(beat);
            this._onActiveBeatsChanged(new ActiveBeatsChangedEventArgs(beatsToHighlight.map(i => i.beat)));
        }
    }

    public readonly playedBeatChanged: IEventEmitterOfT<Beat>;
    private _onPlayedBeatChanged(beat: Beat): void {
        if (this._isDestroyed) {
            return;
        }
        (this.playedBeatChanged as EventEmitterOfT<Beat>).trigger(beat);
        this.platform.triggerEvent('playedBeatChanged', beat);
    }

    public readonly activeBeatsChanged: IEventEmitterOfT<ActiveBeatsChangedEventArgs>;

    private _onActiveBeatsChanged(e: ActiveBeatsChangedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }
        (this.activeBeatsChanged as EventEmitterOfT<ActiveBeatsChangedEventArgs>).trigger(e);
        this.platform.triggerEvent('activeBeatsChanged', e);
    }

    private _isBeatMouseDown: boolean = false;
    private _isNoteMouseDown: boolean = false;
    private _selectionStart?: SelectionInfo;
    private _selectionEnd?: SelectionInfo;

    public readonly beatMouseDown: IEventEmitterOfT<Beat> = new EventEmitterOfT<Beat>();

    public readonly beatMouseMove: IEventEmitterOfT<Beat> = new EventEmitterOfT<Beat>();

    public readonly beatMouseUp: IEventEmitterOfT<Beat | null> = new EventEmitterOfT<Beat | null>();

    public readonly noteMouseDown: IEventEmitterOfT<Note> = new EventEmitterOfT<Note>();

    public readonly noteMouseMove: IEventEmitterOfT<Note> = new EventEmitterOfT<Note>();

    public readonly noteMouseUp: IEventEmitterOfT<Note | null> = new EventEmitterOfT<Note | null>();

    private get _hasCursor() {
        return this.settings.player.playerMode !== PlayerMode.Disabled && this.settings.player.enableCursor;
    }

    private _onBeatMouseDown(originalEvent: SurfacePointerEventArgs, beat: Beat): void {
        if (this._isDestroyed) {
            return;
        }

        if (this._hasCursor && this.settings.player.enablePlaybackRangeSelection) {
            this._selectionStart = { beat };
            this._selectionEnd = undefined;
        }
        this._isBeatMouseDown = true;
        (this.beatMouseDown as EventEmitterOfT<Beat>).trigger(beat);
        this.platform.triggerEvent('beatMouseDown', beat, originalEvent.nativeEvent);
    }

    private _onNoteMouseDown(originalEvent: SurfacePointerEventArgs, note: Note): void {
        if (this._isDestroyed) {
            return;
        }

        this._isNoteMouseDown = true;
        (this.noteMouseDown as EventEmitterOfT<Note>).trigger(note);
        this.platform.triggerEvent('noteMouseDown', note, originalEvent.nativeEvent);
    }

    private _onBeatMouseMove(originalEvent: SurfacePointerEventArgs, beat: Beat): void {
        if (this._isDestroyed) {
            return;
        }

        if (this.settings.player.enablePlaybackRangeSelection) {
            if (!this._selectionEnd || this._selectionEnd.beat !== beat) {
                // ensure we do not clear the selection until we have different beats
                const hasRange = this._selectionStart?.beat !== beat;
                if (hasRange) {
                    this._selectionEnd = { beat };
                    this._cursorSelectRange(this._selectionStart, this._selectionEnd);
                }
            }
        }
        (this.beatMouseMove as EventEmitterOfT<Beat>).trigger(beat);
        this.platform.triggerEvent('beatMouseMove', beat, originalEvent.nativeEvent);
    }

    private _onNoteMouseMove(originalEvent: SurfacePointerEventArgs, note: Note): void {
        if (this._isDestroyed) {
            return;
        }

        (this.noteMouseMove as EventEmitterOfT<Note>).trigger(note);
        this.platform.triggerEvent('noteMouseMove', note, originalEvent.nativeEvent);
    }

    private _onBeatMouseUp(originalEvent: SurfacePointerEventArgs, beat: Beat | null): void {
        if (this._isDestroyed) {
            return;
        }

        if (this._hasCursor) {
            let shouldSeekToBeat = beat && this.settings.player.enableSeekToClick;
            if (this.settings.player.enablePlaybackRangeSelection) {
                if (this._internalApplyPlaybackRangeFromHighlight()) {
                    shouldSeekToBeat = false;
                }
            }

            if (shouldSeekToBeat) {
                this._seekToBeat(beat!);
            }
        }

        (this.beatMouseUp as EventEmitterOfT<Beat | null>).trigger(beat);
        this.platform.triggerEvent('beatMouseUp', beat, originalEvent.nativeEvent);
    }

    private _seekToBeat(beat: Beat) {
        const tickCache = this._tickCache;
        if (!tickCache) {
            return;
        }

        this._currentBeat = null;
        const realStartMasterBarStart: number = tickCache.getMasterBarStart(beat.voice.bar.masterBar);
        const startBeatPlaybackRange = tickCache.getRelativeBeatPlaybackRange(beat);
        const startBeatPlaybackStart = startBeatPlaybackRange?.startTick ?? beat.playbackStart;

        // clamp to playback range
        let beatTick = realStartMasterBarStart + startBeatPlaybackStart;
        const playbackRange = this.playbackRange;
        if (playbackRange) {
            if (beatTick < playbackRange.startTick) {
                beatTick = playbackRange.startTick;
            } else if (beatTick > playbackRange.endTick) {
                beatTick = playbackRange.endTick;
            }
        }

        if (this._player.state === PlayerState.Paused) {
            this._cursorUpdateTick(beatTick, false, 1);
        }
        this.tickPosition = beatTick;
    }

    private _onNoteMouseUp(originalEvent: SurfacePointerEventArgs, note: Note | null): void {
        if (this._isDestroyed) {
            return;
        }

        (this.noteMouseUp as EventEmitterOfT<Note | null>).trigger(note);
        this.platform.triggerEvent('noteMouseUp', note, originalEvent.nativeEvent);
    }

    private _updateSelectionCursor(range: PlaybackRange | null) {
        if (!this._tickCache) {
            return;
        }
        if (range) {
            const startBeat = this._tickCache.findBeat(this._trackIndexLookup!, range.startTick);
            const endBeat = this._tickCache.findBeat(this._trackIndexLookup!, range.endTick);
            if (startBeat && endBeat) {
                const selectionStart: SelectionInfo = { beat: startBeat.beat };
                const selectionEnd: SelectionInfo = { beat: endBeat.beat };
                this._cursorSelectRange(selectionStart, selectionEnd);
            }
        } else {
            this._cursorSelectRange(undefined, undefined);
        }
    }

    private _setupClickHandling(): void {
        const surface = this.surface;
        surface.pointerPressed.on(e => {
            if (this.settings.player.enablePlaybackRangeSelection || this.settings.player.enableSeekToClick) {
                e.preventDefault();
            }
            this._isBeatMouseDown = false;
            this._isNoteMouseDown = false;
            const beat: Beat | null = this._renderer.boundsLookup?.getBeatAtPos(e.x, e.y) ?? null;
            if (beat) {
                this._onBeatMouseDown(e, beat);

                if (this.settings.core.includeNoteBounds) {
                    const note = this._renderer.boundsLookup?.getNoteAtPos(beat, e.x, e.y);
                    if (note) {
                        this._onNoteMouseDown(e, note);
                    }
                }
            }
        });
        surface.pointerMoved.on(e => {
            if (!this._isBeatMouseDown) {
                return;
            }
            const beat: Beat | null = this._renderer.boundsLookup?.getBeatAtPos(e.x, e.y) ?? null;
            if (beat) {
                this._onBeatMouseMove(e, beat);

                if (this._isNoteMouseDown) {
                    const note = this._renderer.boundsLookup?.getNoteAtPos(beat, e.x, e.y);
                    if (note) {
                        this._onNoteMouseMove(e, note);
                    }
                }
            }
        });
        surface.pointerReleased.on(e => {
            if (!this._isBeatMouseDown) {
                return;
            }
            if (this.settings.player.enablePlaybackRangeSelection || this.settings.player.enableSeekToClick) {
                e.preventDefault();
            }
            const beat: Beat | null = this._renderer.boundsLookup?.getBeatAtPos(e.x, e.y) ?? null;
            try {
                this._onBeatMouseUp(e, beat);

                if (this._isNoteMouseDown) {
                    if (beat) {
                        const note = this._renderer.boundsLookup?.getNoteAtPos(beat, e.x, e.y) ?? null;
                        this._onNoteMouseUp(e, note);
                    } else {
                        this._onNoteMouseUp(e, null);
                    }
                }
            } finally {
                this._isBeatMouseDown = false;
                this._isNoteMouseDown = false;
            }
        });
    }

    /**
     * Rebuilds the selection highlight against the current layout. A selection without an end beat yields an empty highlight.
     */
    private _refreshSelectionHighlight() {
        if (!this._selectionStart) {
            return;
        }
        this._selectionStart.bounds = undefined;
        if (this._selectionEnd) {
            this._selectionEnd.bounds = undefined;
        }
        this._cursorSelectRange(this._selectionStart, this._selectionEnd);
    }

    public highlightPlaybackRange(startBeat: Beat, endBeat: Beat) {
        this._selectionStart = { beat: startBeat };
        this._selectionEnd = { beat: endBeat };
        this._cursorSelectRange(this._selectionStart, this._selectionEnd);
    }

    public applyPlaybackRangeFromHighlight() {
        this._internalApplyPlaybackRangeFromHighlight();
    }

    private _internalApplyPlaybackRangeFromHighlight() {
        if (this._selectionEnd) {
            const startTick: number =
                this._tickCache?.getBeatStart(this._selectionStart!.beat) ??
                this._selectionStart!.beat.absolutePlaybackStart;
            const endTick: number =
                this._tickCache?.getBeatStart(this._selectionEnd!.beat) ??
                this._selectionEnd!.beat.absolutePlaybackStart;
            if (endTick < startTick) {
                const t: SelectionInfo = this._selectionStart!;
                this._selectionStart = this._selectionEnd;
                this._selectionEnd = t;
            }
        } else if (!this.settings.player.resetPlaybackRangeOnClick) {
            // no new range selected -> do not reset playback range if respective option is set
            return false;
        }

        if (this._selectionStart && this._tickCache) {
            // get the start and stop ticks (which consider properly repeats)
            const tickCache: MidiTickLookup = this._tickCache;
            const realStartMasterBarStart: number = tickCache.getMasterBarStart(
                this._selectionStart.beat.voice.bar.masterBar
            );
            const startBeatPlaybackRange = tickCache.getRelativeBeatPlaybackRange(this._selectionStart.beat);
            const startBeatPlaybackStart = startBeatPlaybackRange?.startTick ?? this._selectionStart.beat.playbackStart;

            let seekToStart = this.settings.player.enableSeekToClick;

            // set playback range
            if (this._selectionEnd && this._selectionStart.beat !== this._selectionEnd.beat) {
                seekToStart = true;
                const realEndMasterBarStart: number = tickCache.getMasterBarStart(
                    this._selectionEnd.beat.voice.bar.masterBar
                );
                const endBeatPlaybackRange = tickCache.getRelativeBeatPlaybackRange(this._selectionEnd.beat);
                const endBeatPlaybackEnd =
                    endBeatPlaybackRange?.endTick ??
                    this._selectionEnd.beat.playbackStart + this._selectionEnd.beat.playbackDuration;
                const range = new PlaybackRange();
                range.startTick = realStartMasterBarStart + startBeatPlaybackStart;
                range.endTick = realEndMasterBarStart + endBeatPlaybackEnd - 50;
                this.playbackRange = range;
            } else if (this.settings.player.resetPlaybackRangeOnClick) {
                this._selectionStart = undefined;
                this.playbackRange = null;
                this._cursorSelectRange(this._selectionStart, this._selectionEnd);
            }

            if (seekToStart) {
                this._currentBeat = null; // reset current beat so it is updating the cursor
                if (this._player.state === PlayerState.Paused) {
                    this._cursorUpdateTick(realStartMasterBarStart + startBeatPlaybackStart, false, 1);
                }
                this.tickPosition = realStartMasterBarStart + startBeatPlaybackStart;
            }
        }

        return true;
    }

    public clearPlaybackRangeHighlight() {
        this._cursorSelectRange(undefined, undefined);
    }

    public readonly playbackRangeHighlightChanged: IEventEmitterOfT<PlaybackHighlightChangeEventArgs> =
        new EventEmitterOfT<PlaybackHighlightChangeEventArgs>();

    private _cursorSelectRange(startBeat: SelectionInfo | undefined, endBeat: SelectionInfo | undefined): void {
        const cache: BoundsLookup | null = this._renderer.boundsLookup;
        if (!cache) {
            (this.playbackRangeHighlightChanged as EventEmitterOfT<PlaybackHighlightChangeEventArgs>).trigger({});
            return;
        }
        const cursors = this.surface.cursors;
        if (!cursors.isVisible) {
            (this.playbackRangeHighlightChanged as EventEmitterOfT<PlaybackHighlightChangeEventArgs>).trigger({});
            return;
        }

        cursors.clearSelection();
        if (!startBeat || !endBeat || startBeat.beat === endBeat.beat) {
            (this.playbackRangeHighlightChanged as EventEmitterOfT<PlaybackHighlightChangeEventArgs>).trigger({});
            return;
        }

        if (!startBeat.bounds) {
            startBeat.bounds = cache.findBeat(startBeat.beat) ?? undefined;
        }
        if (!endBeat.bounds) {
            endBeat.bounds = cache.findBeat(endBeat.beat) ?? undefined;
        }

        const startTick: number = this._tickCache?.getBeatStart(startBeat.beat) ?? startBeat.beat.absolutePlaybackStart;
        const endTick: number = this._tickCache?.getBeatStart(endBeat.beat) ?? endBeat.beat.absolutePlaybackStart;
        if (endTick < startTick) {
            const t: SelectionInfo = startBeat;
            startBeat = endBeat;
            endBeat = t;
        }

        const eventArgs: PlaybackHighlightChangeEventArgs = {
            startBeat: startBeat.beat,
            startBeatBounds: startBeat.bounds,
            endBeat: endBeat.beat,
            endBeatBounds: endBeat.bounds,
            highlightBlocks: []
        };

        let startX: number = startBeat.bounds!.realBounds.x;
        if (startBeat.beat.index === 0) {
            startX = startBeat.bounds!.barBounds.masterBarBounds.realBounds.x;
        }

        let endX: number = endBeat.bounds!.realBounds.x + endBeat.bounds!.realBounds.w;
        if (endBeat.beat.index === endBeat.beat.voice.beats.length - 1) {
            endX =
                endBeat.bounds!.barBounds.masterBarBounds.realBounds.x +
                endBeat.bounds!.barBounds.masterBarBounds.realBounds.w;
        }
        // if the selection goes across multiple staves, we need a special selection highlighting
        if (
            startBeat.bounds!.barBounds.masterBarBounds.staffSystemBounds !==
            endBeat.bounds!.barBounds.masterBarBounds.staffSystemBounds
        ) {
            // from the startbeat to the end of the staff,
            // then fill all staffs until the end-beat staff
            // then from staff-start to the end beat (or to end of bar if it's the last beat)
            const staffStartX: number = startBeat.bounds!.barBounds.masterBarBounds.staffSystemBounds!.visualBounds.x;
            const staffEndX: number =
                startBeat.bounds!.barBounds.masterBarBounds.staffSystemBounds!.visualBounds.x +
                startBeat.bounds!.barBounds.masterBarBounds.staffSystemBounds!.visualBounds.w;
            const startSelectionBounds = new Bounds(
                startX,
                startBeat.bounds!.barBounds.masterBarBounds.visualBounds.y,
                staffEndX - startX,
                startBeat.bounds!.barBounds.masterBarBounds.visualBounds.h
            );
            cursors.addSelection(startSelectionBounds);
            eventArgs.highlightBlocks!.push(startSelectionBounds);

            const staffStartIndex: number = startBeat.bounds!.barBounds.masterBarBounds.staffSystemBounds!.index + 1;
            const staffEndIndex: number = endBeat.bounds!.barBounds.masterBarBounds.staffSystemBounds!.index;
            for (let staffIndex = staffStartIndex; staffIndex < staffEndIndex; staffIndex++) {
                const staffBounds: StaffSystemBounds = cache.staffSystems[staffIndex];
                const middleSelectionBounds = new Bounds(
                    staffStartX,
                    staffBounds.visualBounds.y,
                    staffEndX - staffStartX,
                    staffBounds.visualBounds.h
                );
                eventArgs.highlightBlocks!.push(middleSelectionBounds);

                cursors.addSelection(middleSelectionBounds);
            }
            const endSelectionBounds = new Bounds(
                staffStartX,
                endBeat.bounds!.barBounds.masterBarBounds.visualBounds.y,
                endX - staffStartX,
                endBeat.bounds!.barBounds.masterBarBounds.visualBounds.h
            );
            eventArgs.highlightBlocks!.push(endSelectionBounds);

            cursors.addSelection(endSelectionBounds);
        } else {
            // if the beats are on the same staff, we simply highlight from the startbeat to endbeat
            const selectionBounds = new Bounds(
                startX,
                startBeat.bounds!.barBounds.masterBarBounds.visualBounds.y,
                endX - startX,
                startBeat.bounds!.barBounds.masterBarBounds.visualBounds.h
            );

            cursors.addSelection(selectionBounds);
            eventArgs.highlightBlocks!.push(selectionBounds);
        }

        (this.playbackRangeHighlightChanged as EventEmitterOfT<PlaybackHighlightChangeEventArgs>).trigger(eventArgs);
    }

    public readonly scoreLoaded: IEventEmitterOfT<Score>;
    /**
     * @returns true if the caller has to generate the midi for the current player
     * (a new player generates it once it is ready).
     */
    private _onScoreLoaded(score: Score): boolean {
        if (this._isDestroyed) {
            return false;
        }
        (this.scoreLoaded as EventEmitterOfT<Score>).trigger(score);
        this.platform.triggerEvent('scoreLoaded', score);
        return !this._setupOrDestroyPlayer();
    }

    /**
     * Whether the score can be handed to the renderer before its midi is generated.
     * A synchronous renderer gains nothing from it, and beat timers are only known after the midi generation.
     */
    private _canRenderBeforeMidi(score: Score): boolean {
        if (this._renderer.instance instanceof ScoreRenderer) {
            return false;
        }
        for (const track of score.tracks) {
            for (const staff of track.staves) {
                for (const bar of staff.bars) {
                    for (const voice of bar.voices) {
                        for (const beat of voice.beats) {
                            if (beat.showTimer) {
                                return false;
                            }
                        }
                    }
                }
            }
        }
        return true;
    }

    public readonly resize: IEventEmitterOfT<ResizeEventArgs> = new EventEmitterOfT<ResizeEventArgs>();
    private _onResize(e: ResizeEventArgs): void {
        if (this._isDestroyed) {
            return;
        }
        (this.resize as EventEmitterOfT<ResizeEventArgs>).trigger(e);
        this.platform.triggerEvent('resize', e);
    }

    public readonly renderStarted: IEventEmitterOfT<boolean> = new EventEmitterOfT<boolean>();
    private _onRenderStarted(resize: boolean): void {
        if (this._isDestroyed) {
            return;
        }
        (this.renderStarted as EventEmitterOfT<boolean>).trigger(resize);
        this.platform.triggerEvent('renderStarted', resize);
    }

    public readonly renderFinished: IEventEmitterOfT<RenderFinishedEventArgs> =
        new EventEmitterOfT<RenderFinishedEventArgs>();
    private _onRenderFinished(renderingResult: RenderFinishedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }
        (this.renderFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(renderingResult);
        this.platform.triggerEvent('renderFinished', renderingResult);
    }

    public readonly postRenderFinished: IEventEmitter = new EventEmitter();
    private _onPostRenderFinished(): void {
        if (this._isDestroyed) {
            return;
        }

        this._beatVisibilityChecker.bounds = this.boundsLookup;

        this._currentBeat = null;
        this._cursorUpdateTick(this._previousTick, false, 1, false, true);
        this._refreshSelectionHighlight();

        (this.postRenderFinished as EventEmitter).trigger();
        this.platform.triggerEvent('postRenderFinished', null);
    }

    public readonly error: IEventEmitterOfT<Error> = new EventEmitterOfT<Error>();

    public onError(error: Error): void {
        if (this._isDestroyed) {
            return;
        }
        Logger.error('API', 'An unexpected error occurred', error);
        (this.error as EventEmitterOfT<Error>).trigger(error);
        this.platform.triggerEvent('error', error);
    }

    public get playerReady(): IEventEmitter {
        return this._player.readyForPlayback;
    }

    private _onPlayerReady(): void {
        if (this._isDestroyed) {
            return;
        }
        this.platform.triggerEvent('playerReady', null);
    }

    public get playerFinished(): IEventEmitter {
        return this._player.finished;
    }
    private _onPlayerFinished(): void {
        if (this._isDestroyed) {
            return;
        }
        this.platform.triggerEvent('playerFinished', null);
    }

    public get soundFontLoaded(): IEventEmitter {
        return this._player.soundFontLoaded;
    }
    private _onSoundFontLoaded(): void {
        if (this._isDestroyed) {
            return;
        }
        this.platform.triggerEvent('soundFontLoaded', null);
    }

    public readonly midiLoad: IEventEmitterOfT<MidiFile> = new EventEmitterOfT<MidiFile>();
    private _onMidiLoad(e: MidiFile): void {
        if (this._isDestroyed) {
            return;
        }
        (this.midiLoad as EventEmitterOfT<MidiFile>).trigger(e);
        this.platform.triggerEvent('midiLoad', e);
    }

    public readonly midiLoaded: IEventEmitterOfT<PositionChangedEventArgs>;
    private _onMidiLoaded(e: PositionChangedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }
        (this.midiLoaded as EventEmitterOfT<PositionChangedEventArgs>).trigger(e);
        this.platform.triggerEvent('midiFileLoaded', e);
    }

    public get playerStateChanged(): IEventEmitterOfT<PlayerStateChangedEventArgs> {
        return this._player.stateChanged;
    }

    private _onPlayerStateChanged(e: PlayerStateChangedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }

        if (!e.stopped && e.state === PlayerState.Paused) {
            const currentBeat = this._currentBeat;
            const tickCache = this._tickCache;
            if (currentBeat && tickCache) {
                this._player.tickPosition = tickCache.getBeatStart(currentBeat.beat);
                this.scrollToCursor();
            }
        }

        this.platform.triggerEvent('playerStateChanged', e);
    }

    public get playerPositionChanged(): IEventEmitterOfT<PositionChangedEventArgs> {
        return this._player.positionChanged;
    }

    private _onPlayerPositionChanged(e: PositionChangedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }

        this.platform.beginInvoke(() => {
            const cursorSpeed = e.modifiedTempo / e.originalTempo;
            this._cursorUpdateTick(e.currentTick, false, cursorSpeed, false, e.isSeek);
        });

        this.platform.triggerEvent('playerPositionChanged', e);
    }

    public get midiEventsPlayed(): IEventEmitterOfT<MidiEventsPlayedEventArgs> {
        return this._player.midiEventsPlayed;
    }

    private _onMidiEventsPlayed(e: MidiEventsPlayedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }
        this.platform.triggerEvent('midiEventsPlayed', e);
    }

    public get playbackRangeChanged(): IEventEmitterOfT<PlaybackRangeChangedEventArgs> {
        return this._player.playbackRangeChanged;
    }
    private _onPlaybackRangeChanged(e: PlaybackRangeChangedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }
        this.platform.triggerEvent('playbackRangeChanged', e);
    }

    public readonly settingsUpdated: IEventEmitter = new EventEmitter();
    private _onSettingsUpdated(): void {
        if (this._isDestroyed) {
            return;
        }
        (this.settingsUpdated as EventEmitter).trigger();
        this.platform.triggerEvent('settingsUpdated', null);
    }

    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        return await this._player.enumerateOutputDevices();
    }

    public async setOutputDevice(device: ISynthOutputDevice | null): Promise<void> {
        await this._player.setOutputDevice(device);
    }

    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        return await this._player.getOutputDevice();
    }

    public async exportAudio(options: AudioExportOptions): Promise<IAudioExporter> {
        if (!this.score) {
            throw new AlphaTabError(AlphaTabErrorType.General, 'No song loaded');
        }

        let exporter: IAudioExporterWorker;
        if (this._player.instance) {
            exporter = this._player.createAudioExporter();
        } else {
            if (!options.soundFonts && this._actualPlayerMode !== PlayerMode.EnabledSynthesizer) {
                Logger.warning('AudioExport', 'The audio export is silent: no sound font is loaded');
            }
            exporter = this.platform.createWorkerAudioExporter(null);
        }

        const score = this.score!;

        const midiFile: MidiFile = new MidiFile();
        const handler: AlphaSynthMidiFileHandler = new AlphaSynthMidiFileHandler(midiFile);
        const generator: MidiFileGenerator = new MidiFileGenerator(score, this.settings, handler);
        generator.applyTranspositionPitches = false;
        generator.generate();

        const optionsWithChannels = new AudioExportOptions();
        optionsWithChannels.soundFonts = options.soundFonts;
        optionsWithChannels.sampleRate = options.sampleRate;
        optionsWithChannels.useSyncPoints = options.useSyncPoints;
        optionsWithChannels.masterVolume = options.masterVolume;
        optionsWithChannels.metronomeVolume = options.metronomeVolume;
        if (options.playbackRange) {
            optionsWithChannels.playbackRange = AlphaSynthWrapper.shiftPlaybackRangeToPlayer(
                options.playbackRange,
                handler.tickShift
            )!;
        }

        for (const [trackIndex, volume] of options.trackVolume) {
            if (trackIndex < this.score.tracks.length) {
                const track = this.score.tracks[trackIndex];
                optionsWithChannels.trackVolume.set(track.playbackInfo.primaryChannel, volume);
                optionsWithChannels.trackVolume.set(track.playbackInfo.secondaryChannel, volume);
            }
        }

        for (const [trackIndex, semitones] of options.trackTranspositionPitches) {
            if (trackIndex < this.score.tracks.length) {
                const track = this.score.tracks[trackIndex];
                optionsWithChannels.trackTranspositionPitches.set(track.playbackInfo.primaryChannel, semitones);
                optionsWithChannels.trackTranspositionPitches.set(track.playbackInfo.secondaryChannel, semitones);
            }
        }

        const syncPoints = AlphaSynthWrapper.shiftSyncPointsToPlayer(
            generator.syncPoints,
            handler.tickShift,
            generator.tickLookup.timeShift
        );
        await exporter.initialize(optionsWithChannels, midiFile, syncPoints, generator.transpositionPitches);

        return exporter;
    }
}
