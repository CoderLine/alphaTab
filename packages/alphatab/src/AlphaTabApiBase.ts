import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { AlphaTabSource, AlphaTabSourceKind } from '@coderline/alphatab/AlphaTabSource';
import { AlphaTabState } from '@coderline/alphatab/AlphaTabState';
import type { CoreSettings } from '@coderline/alphatab/CoreSettings';
import type { ICursorHandler } from '@coderline/alphatab/CursorHandler';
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
import type {
    MetaDataEvent,
    MetaEvent,
    MetaNumberEvent,
    Midi20PerNotePitchBendEvent,
    SystemCommonEvent,
    SystemExclusiveEvent
} from '@coderline/alphatab/midi/DeprecatedEvents';
import type {
    AlphaTabMetronomeEvent,
    AlphaTabRestEvent,
    ControlChangeEvent,
    EndOfTrackEvent,
    MidiEvent,
    MidiEventType,
    NoteBendEvent,
    NoteOffEvent,
    NoteOnEvent,
    PitchBendEvent,
    ProgramChangeEvent,
    TempoChangeEvent,
    TimeSignatureEvent
} from '@coderline/alphatab/midi/MidiEvent';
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
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { IPlatformFacade } from '@coderline/alphatab/platform/IPlatformFacade';
import type { IUiFacade } from '@coderline/alphatab/platform/IUiFacade';
import { CursorHandlerPlacement } from '@coderline/alphatab/platform/shim/CursorHandlerPlacement';
import { type PlatformBinding, PlatformBindingBase } from '@coderline/alphatab/platform/shim/PlatformBinding';
import { ResizeEventArgs } from '@coderline/alphatab/ResizeEventArgs';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { IScoreRenderer, RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { ScoreRendererWrapper } from '@coderline/alphatab/rendering/ScoreRendererWrapper';
import { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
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
import { SourceApplier } from '@coderline/alphatab/SourceApplier';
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
interface BeatRange {
    startBeat: Beat;
    endBeat: Beat;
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
 * This class represents the public API of alphaTab and provides all logic to display
 * a music sheet in any UI using the given {@link IUiFacade}
 * @param <TSettings> The UI object holding the settings.
 * @public
 */
export class AlphaTabApiBase<TSettings> {
    private _startTime: number = 0;
    private _trackIndexes: number[] | null = null;
    private _trackIndexLookup: Set<number> | null = null;
    private readonly _beatVisibilityChecker = new BoundsLookupVisibilityChecker();
    private _isDestroyed: boolean = false;
    private _isRenderScaleChanged: boolean = false;
    private _score: Score | null = null;
    private _tracks: Track[] = [];
    private _actualPlayerMode: PlayerMode = PlayerMode.Disabled;
    /** The resolved player mode whose preset the switches of {@link player} started from. */
    private _switchPresetMode: PlayerMode = PlayerMode.Disabled;
    private _useSyncPoints: boolean = true;
    /** The player instance {@link loadMidiForScore} handed its MIDI to last. */
    private _midiPlayer: IAlphaSynth | undefined = undefined;
    /** The sync points the player and the tick cache got last. */
    private _syncPoints: BackingTrackSyncPoint[] = [];
    private readonly _player: AlphaSynthWrapper;
    private _renderer: ScoreRendererWrapper;
    private readonly _binding: PlatformBinding<TSettings>;

    private _defaultScrollHandler?: IScrollHandler;
    private _defaultCursorPlacement: ICursorPlacement | null = null;
    private _customCursorPlacement: ICursorPlacement | null = null;
    private _customCursorHandler?: ICursorHandler;
    /** Whether the renderer was asked to lay out while the surface was visible, so at a real width. */
    private _hasRenderedWhileVisible: boolean = false;
    /** Stops the one render waiting for the platform to be able to render (`canRenderChanged`); `null` if none. */
    private _deferredRender: (() => void) | null = null;
    /** The hints of the latest render while one waits. */
    private _deferredRenderHints: RenderHints | undefined = undefined;

    /**
     * An indicator by how many midi-ticks the song contents are shifted.
     * Grace beats at start might require a shift for the first beat to start at 0.
     * The ticks and times the API and its events report are already translated to the music notation; the shift
     * applies to the generated MIDI file itself and to the positions of audio export chunks.
     */
    public get midiTickShift() {
        return this._player.midiTickShift;
    }

    /**
     * The actual player mode which is currently active.
     * @remarks
     * Allows determining whether a backing track or the synthesizer is active in case automatic detection is enabled.
     * @category Properties - Player
     * @since 1.6.0
     */
    public get actualPlayerMode(): PlayerMode {
        return this._actualPlayerMode;
    }

    /**
     * The UI facade used for interacting with the user interface (like the browser).
     * @remarks
     * The implementation depends on the platform alphaTab is running in (e.g. the web version in the browser, WPF in .net etc.)
     *
     * In 1.x a custom scroll handler ({@link customScrollHandler}) scrolls through its scroll members
     * (`getScrollContainer`, `getOffset`, `scrollToX`, `scrollToY`, `stopScrolling`); 2.0 replaces them. Its other
     * members are deprecated.
     * @category Properties - Core
     * @since 0.9.4
     */
    public readonly uiFacade: IUiFacade<TSettings>;

    /**
     * The UI container that holds the whole alphaTab control.
     * @remarks
     * Gets the UI container that represents the element on which alphaTab was initialized. Note that this is not the raw instance, but a UI framework specific wrapper for alphaTab.
     * @category Properties - Core
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * const container = api.container;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * var container = api.Container;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * val container = api.container;
     * ```
     * @deprecated The UI containers are part of the platform integration of alphaTab and will be removed in 2.0.
     */
    public readonly container: IContainer;

    /**
     * The services of the platform alphaTab runs on.
     * @internal
     */
    public readonly platform: IPlatformFacade<TSettings>;

    /**
     * The view hosts attach to: the rendered partials, the cursors and the input.
     * @internal
     */
    public readonly surface: AlphaTabSurface;

    /**
     * The score renderer used for rendering the music sheet.
     * @remarks
     * This is the low-level API responsible for the actual rendering engine.
     * Gets access to the underling {@link IScoreRenderer} that is used for the rendering.
     *
     * @category Properties - Core
     * @since 0.9.4
     */
    public get renderer(): IScoreRenderer {
        return this._renderer;
    }

    /**
     * The score holding all information about the song being rendered
     * @category Properties - Core
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * updateScoreInfo(api.score);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * UpdateScoreInfo(api.Score);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * updateScoreInfo(api.score)
     * ```
     */
    public get score(): Score | null {
        return this._score;
    }

    /**
     * The settings that are used for rendering the music notation.
     * @remarks
     * Gets access to the underling {@link Settings} object that is currently used by alphaTab.
     *
     * @category Properties - Core
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * showSettingsModal(api.settings);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * ShowSettingsDialog(api.Settings);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * showSettingsDialog(api.settings)
     * ```
     */
    public settings!: Settings;

    /**
     * The list of the tracks that are currently rendered.
     *
     * @category Properties - Core
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * highlightCurrentTracksInTrackSelector(api.tracks);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * HighlightCurrentTracksInTrackSelector(api.Tracks);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * highlightCurrentTracksInTrackSelector(api.tracks)
     * ```
     */
    public get tracks(): Track[] {
        return this._tracks;
    }

    /**
     * The UI container that will hold all rendered results.
     * @since 0.9.4
     * @category Properties - Core
     * @deprecated The UI containers are part of the platform integration of alphaTab and will be removed in 2.0.
     */
    public readonly canvasElement: IContainer;

    /**
     * Initializes a new instance of the {@link AlphaTabApiBase} class.
     * @param uiFacade The UI facade to use for interacting with the user interface.
     * @param settings The UI settings object to use for loading the settings.
     */
    public constructor(uiFacade: IUiFacade<TSettings>, settings: TSettings) {
        this._resizeOnceVisible = () => this._onVisibleForResize();
        if (!(uiFacade instanceof PlatformBindingBase)) {
            throw new AlphaTabError(
                AlphaTabErrorType.General,
                'Custom UI facades are not supported: create the API object with the UI facade of an alphaTab control.'
            );
        }
        const binding = uiFacade as unknown as PlatformBinding<TSettings>;
        this.uiFacade = uiFacade;
        this._binding = binding;
        const platform = binding.platform;
        this.platform = platform;
        this.settings = binding.convertSettings(settings);
        this.surface = new AlphaTabSurface(
            () => platform.now(),
            result => platform.discardRenderResult(result)
        );
        this.surface.touchHoldTime = platformTime => this.settings.player.touchHoldTimeInMilliseconds ?? platformTime;
        binding.bindSurface(this.surface);
        this.container = binding.rootContainer;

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
        this._state = AlphaTabState.create(this);
        // before initialize: platforms can subscribe to every event, the player events of the wrapper included
        this._setupPlayerWrapper();
        platform.initialize(this);
        Logger.logLevel = this.settings.core.logLevel;

        this.settings.handleBackwardsCompatibility();

        Environment.printEnvironmentInfo(false);

        this.canvasElement = binding.canvasContainer;
        const surface = this.surface;
        this._renderer = new ScoreRendererWrapper();
        this._renderer.renderScale = surface.renderScale;
        this._setRendererInstance(
            this._useWorkerRenderer() ? platform.createWorkerRenderer() : new ScoreRenderer(this.settings)
        );
        surface.requestRenderResult = resultId => this._renderer.renderResult(resultId);
        surface.renderSurface.lazyLoading = () => this.settings.core.enableLazyLoading;
        surface.renderSurface.cannotDraw = () => {
            this.onError(
                new AlphaTabError(
                    AlphaTabErrorType.General,
                    `The host cannot draw the results of the render engine "${this.settings.core.engine}" (core.engine), so nothing is shown. Use an engine the host draws, e.g. "skia" in the native controls.`
                )
            );
        };

        const surfaceChanged = platform.throttle(() => this._onSurfaceChanged(), platform.resizeThrottle);
        surface.rootResized.on(surfaceChanged);
        surface.renderScaleChanged.on(() => {
            this._renderer.renderScale = surface.renderScale;
            this._isRenderScaleChanged = true;
            surfaceChanged();
        });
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
        platform.beginInvoke(() => {
            if (this._isDestroyed) {
                return;
            }
            surface.whenVisible(() => this._initialRender());
        });
    }

    private readonly _state: AlphaTabState;

    /**
     * The observable state of this API object, for data binding: the same instance as the state of every control
     * displaying it. It follows the events first, so every handler of an app reads the state of the event it handles.
     * @internal web
     * @category Properties - Core
     * @since 1.10.0
     */
    public get state(): AlphaTabState {
        return this._state;
    }

    private _sources: SourceApplier<TSettings> | null = null;

    /**
     * Applies the source and the tracks of the controls showing this API object; created on first use.
     * @internal
     */
    public get sources(): SourceApplier<TSettings> {
        let sources = this._sources;
        if (sources === null) {
            sources = new SourceApplier<TSettings>(this);
            this._sources = sources;
        }
        return sources;
    }

    /**
     * Lays out again when the root width changed. After a render scale change the visible images are requested
     * again unless a relayout of the same turn replaces them, or without lazy loading the score is rendered again
     * unless a resize of the same turn does it; a pure scale change fires no `resize` event.
     */
    private _onSurfaceChanged(): void {
        if (this._isDestroyed) {
            return;
        }
        const isResize = this.surface.rootWidth !== this._renderer.width;
        if (isResize) {
            this.triggerResize();
        }
        if (!this._isRenderScaleChanged) {
            return;
        }
        this._isRenderScaleChanged = false;
        const model = this.surface.renderSurface;
        if (model.lazyLoading()) {
            const isRelayout =
                isResize &&
                this.surface.isVisible &&
                Environment.getLayoutEngineFactory(this.settings.display.layoutMode).supportsResize;
            if (!isRelayout) {
                model.requestVisible();
            }
        } else if (!isResize && model.isRenderScaleSensitive && this.score) {
            this.render();
        }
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
                const engine = this.settings.core.engine;
                model.isRenderScaleSensitive = Environment.getRenderEngineFactory(engine).isRenderScaleSensitive;
                model.setEngine(engine);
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
     * score unless it was already laid out at a visible size or a render waits for the platform.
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
        } else if (this.score && !this._hasRenderedWhileVisible && this._deferredRender === null) {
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
            // a player keeps a MIDI it received before it became ready
            if (player.instance !== this._midiPlayer) {
                this.loadMidiForScore();
            }
        });
        player.readyForPlayback.on(() => {
            this._onPlayerReady();
        });
        player.soundFontLoaded.on(this._onSoundFontLoaded.bind(this));
        player.soundFontLoadFailed.on(this._onSoundFontLoadFailed.bind(this));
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

    /**
     * Destroys the alphaTab control and restores the initial state of the UI.
     * @remarks
     * This function destroys the alphaTab control and tries to restore the initial state of the UI. This might be useful if
     * our website is quite dynamic and you need to uninitialize alphaTab from an element again. After destroying alphaTab
     * it cannot be used anymore. Any further usage leads to unexpected behavior.
     *
     * @category Methods - Core
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.destroy();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.Destroy();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.destroy()
     * ```
     */
    public destroy(): void {
        this._isDestroyed = true;
        this._loadGeneration++;
        this._stopDeferredRender();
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
        this._pressedBeat = undefined;
        this._pressedNote = undefined;
        this._selection = undefined;
        this._playbackRangeBeats = undefined;
    }

    /**
     * Applies any changes that were done to the settings object. With `change`, the method makes the changes itself and renders the loaded score again;
     * without it, nothing is rendered.
     * @param change Changes the settings object, which is passed to it ({@since 1.10.0}).
     * @remarks
     * By default alphaTab will not trigger any re-rendering or settings update just if the settings object itself was changed. This method must be called
     * to trigger an update of the settings in all components, the {@link renderer} and the player included.
     *
     * There are two ways to call it:
     *
     * * With `change`, the method does everything in one call: it runs `change` on the {@link settings}, applies them and renders the loaded score again,
     *   once. Without a loaded score nothing is rendered; the next score renders with the new settings.
     * * Without `change`, the method applies what you already changed on {@link settings} and does not render. Call {@link render} afterwards to see
     *   changes of the display or the notation. Changes of the player, like its mode or the cursor, need no render.
     *
     * On the web, `change` can also be a settings object; it is applied without rendering.
     *
     * @category Methods - Core
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     *
     * // changes, applies and renders
     * api.updateSettings(settings => {
     *     settings.display.scale = 2.0;
     * });
     *
     * // the same in single steps
     * api.settings.display.scale = 2.0;
     * api.updateSettings();
     * api.render();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     *
     * // changes, applies and renders
     * api.UpdateSettings(settings => settings.Display.Scale = 2.0);
     *
     * // the same in single steps
     * api.Settings.Display.Scale = 2.0;
     * api.UpdateSettings();
     * api.Render();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     *
     * // changes, applies and renders
     * api.updateSettings { settings ->
     *     settings.display.scale = 2.0
     * }
     *
     * // the same in single steps
     * api.settings.display.scale = 2.0
     * api.updateSettings()
     * api.render()
     * ```
     */
    public updateSettings(change?: (settings: Settings) => void): void {
        if (change) {
            change(this.settings);
        }

        this.settings.handleBackwardsCompatibility();

        const score = this.score;
        if (score) {
            ModelUtils.applyPitchOffsets(this.settings, score);
        }

        this._updateRenderer();

        this._renderer.updateSettings(this.settings);
        this._setupOrDestroyPlayer();

        this._onSettingsUpdated();

        if (change && this.score) {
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
     * @internal
     */
    public get loadGeneration(): number {
        return this._loadGeneration;
    }

    /**
     * Whether a load started by {@link load} or {@link loadSource} has not completed and no newer request
     * superseded it.
     * @internal
     */
    public get isLoadPending(): boolean {
        return this._pendingLoadGeneration === this._loadGeneration;
    }

    /**
     * Initiates a load of the score using the given data.
     * @returns true if the data object is supported and a load was initiated, otherwise false
     * @param scoreData The data container supported by {@link IUiFacade}.  The supported types is depending on the platform:
     *
     * * A `alphaTab.model.Score` instance (all platforms)
     * * A `ArrayBuffer` or `Uint8Array` containing one of the supported file formats (all platforms, native byte array or input streams on other platforms)
     * * A url from where to download the binary data of one of the supported file formats (browser only)
     *
     * @param trackIndexes The indexes of the tracks from the song that should be rendered. If not provided, the first track of the
     * song will be shown.
     * @remarks
     * The newest request for the displayed score wins: when another `load`, a {@link tex} or the rendering of another
     * score starts before a load completes, the result and the error of that load are dropped.
     * Rendering other tracks of the displayed score does not affect a pending load.
     * @category Methods - Player
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.load('/assets/MyFile.gp');
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.Load(System.IO.File.OpenRead("MyFile.gp"));
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * contentResolver.openInputStream(uri).use {
     *     api.load(it)
     * }
     * ```
     */
    public load(scoreData: unknown, trackIndexes?: number[]): boolean {
        if (scoreData instanceof AlphaTabSource) {
            return this.loadSource(scoreData, _ => trackIndexes);
        }
        try {
            return this._load(scoreData, _ => trackIndexes);
        } catch (e) {
            this.onError(e as Error);
            return false;
        }
    }

    /**
     * Loads `source` like {@link load} or {@link tex}; the tracks to render are resolved once the score is loaded.
     * Errors reach the error event. Does nothing once the API object is destroyed.
     * @returns false if the platform does not support the source, and nothing was started.
     * @internal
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
                        this._internalRenderTracks(score, this._tracksOf(score, resolveTracks(score)), undefined);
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

    /**
     * Initiates a rendering of the given score.
     * @param score The score containing the tracks to be rendered.
     * @param trackIndexes The indexes of the tracks from the song that should be rendered. If not provided, the first track of the
     * song will be shown.
     * @param renderHints Additional hints to respect during layouting and rendering.
     *
     * @category Methods - Core
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.RenderScore(generateScore(),[ 2, 3 ]);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.RenderScore(GenerateScore(), new double[] { 2, 3 });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.renderScore(generateScore(), alphaTab.collections.DoubleList(2, 3));
     * ```
     */
    public renderScore(score: Score, trackIndexes?: number[], renderHints?: RenderHints): void {
        this._internalRenderTracks(score, this._tracksOf(score, trackIndexes), renderHints);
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
                    if (index >= 0 && index < score.tracks.length) {
                        tracks.push(score.tracks[index]);
                    }
                }
            }
        }
        return tracks;
    }

    /**
     * Renders the given list of tracks.
     * @param tracks The tracks to render. They must all belong to the same score.
     * @param renderHints Additional hints to respect during layouting and rendering.
     *
     * @category Methods - Core
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.renderTracks([api.score.tracks[0], api.score.tracks[1]]);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.RenderTracks(new []{
     *     api.Score.Tracks[2],
     *     api.Score.Tracks[3]
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.renderTracks(alphaTab.collections.List(
     *     api.score.tracks[2],
     *     api.score.tracks[3]
     * }
     * ```
     */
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
            this._internalRenderTracks(score, tracks, renderHints);
        }
    }

    private _internalRenderTracks(score: Score, tracks: Track[], renderHints: RenderHints | undefined): void {
        ModelUtils.applyPitchOffsets(this.settings, score);
        if (score !== this.score) {
            this._loadGeneration++;
            this._score = score;
            this._tracks = tracks;
            this._tickCache = null;
            this._trackIndexes = [];
            for (const track of tracks) {
                this._trackIndexes.push(track.index);
            }
            this._trackIndexLookup = new Set<number>(this._trackIndexes);
            this._resetTrackMix(score);
            this._isBeatMouseDown = false;
            if (this._selection || this.playbackRange) {
                this.playbackRange = null;
            }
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

    /**
     * Starts a new score with the notated mix: no program, balance, mute, solo or live transposition, and a mix factor of 1 on the
     * channels of its tracks. Before `scoreLoaded`, so mixer changes made there apply.
     */
    private _resetTrackMix(score: Score): void {
        const player = this._player;
        player.resetChannelStates();
        for (const track of score.tracks) {
            player.setChannelVolume(track.playbackInfo.primaryChannel, 1);
            player.setChannelVolume(track.playbackInfo.secondaryChannel, 1);
        }
    }

    /**
     * Lays out again at the current root width. A root without width keeps its layout until it has one again.
     * @internal
     */
    public triggerResize(): void {
        if (!this.surface.isVisible) {
            Logger.debug(
                'Rendering',
                'AlphaTab container was invisible while autosizing, waiting for element to become visible'
            );
            this.surface.whenVisible(this._resizeOnceVisible);
        } else if (this.surface.rootWidth > 0) {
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
    private readonly _resizeOnceVisible: () => void;

    private _onVisibleForResize(): void {
        if (this.surface.rootWidth !== this._renderer.width) {
            Logger.debug('Rendering', 'AlphaTab container became visible, doing autosizing');
            this.triggerResize();
        }
    }

    /**
     * Tells alphaTab to render the given alphaTex.
     * @param tex The alphaTex code to render.
     * @param tracks If set, the given tracks will be rendered, otherwise the first track only will be rendered.
     * @category Methods - Core
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.tex("\\title 'Test' . 3.3.4");
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.Tex("\\title 'Test' . 3.3.4");
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.tex("\\title 'Test' . 3.3.4");
     * ```
     */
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
            this._internalRenderTracks(score, this._tracksOf(score, resolveTracks(score)), undefined);
        } catch (e) {
            this.onError(e as Error);
        }
    }

    /**
     * Triggers a load of the soundfont from the given data.
     * @remarks
     * AlphaTab only supports SoundFont2 and SoundFont3 {@since 1.4.0} encoded soundfonts for loading. To load a soundfont the player must be enabled in advance.
     *
     * Loading a soundfont while one is loaded pauses a playing player. The first soundfont does not pause it: a playback that
     * started without one continues, and the sound joins at the current position.
     *
     * @param data The data object to decode. The supported data types is depending on the platform.
     *
     * * A `ArrayBuffer` or `Uint8Array` (all platforms, native byte array or input streams on other platforms)
     * * A url from where to download the binary data of one of the supported file formats (browser only)
     *
     * @param append Whether to fully replace or append the data from the given soundfont.
     * @returns `true` if the passed in object is a supported format and loading was initiated, otherwise `false`.
     * Without a {@link player} nothing is loaded and a warning is logged.
     *
     * @category Methods - Player
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.loadSoundFont('/assets/MyFile.sf2');
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.LoadSoundFont(System.IO.File.OpenRead("MyFile.sf2"));
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * contentResolver.openInputStream(uri).use {
     *     api.loadSoundFont(it)
     * }
     * ```
     */
    public loadSoundFont(data: unknown, append: boolean = false): boolean {
        if (!this.player) {
            // a download may end after the API object was destroyed
            if (!this._isDestroyed) {
                Logger.warning(
                    'AlphaSynth',
                    'The SoundFont is not loaded: no player exists. The player is disabled, or its mode is EnabledAutomatic and no score is loaded yet.'
                );
            }
            return false;
        }
        return this.platform.loadSoundFont(data, append);
    }

    /**
     * Unloads all presets from previously loaded SoundFonts.
     * @remarks
     * This function resets the player internally to not have any SoundFont loaded anymore. This allows you to reduce the memory usage of the page
     * if multiple partial SoundFonts are loaded via `loadSoundFont(..., true)`. Depending on the workflow you might also just want to use `loadSoundFont(..., false)` once
     * instead of unloading the previous SoundFonts.
     *
     * @category Methods - Player
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.loadSoundFont('/assets/guitars.sf2', true);
     * api.loadSoundFont('/assets/pianos.sf2', true);
     * // ..
     * api.resetSoundFonts();
     * api.loadSoundFont('/assets/synths.sf2', true);
     * ```
     *
     * @example
     * C#
     * ```cs
     *var api = new AlphaTabApi<MyControl>(...);
     *api.LoadSoundFont(System.IO.File.OpenRead("guitars.sf2"), true);
     *api.LoadSoundFont(System.IO.File.OpenRead("pianos.sf2"), true);
     *...
     *api.ResetSoundFonts();
     *api.LoadSoundFont(System.IO.File.OpenRead("synths.sf2"), true);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.loadSoundFont(readResource("guitars.sf2"), true)
     * api.loadSoundFont(readResource("pianos.sf2"), true)
     * ...
     * api.resetSoundFonts()
     * api.loadSoundFont(readResource("synths.sf2"), true)
     * ```
     */
    public resetSoundFonts(): void {
        this._player.resetSoundFonts();
    }

    /**
     * Initiates a re-rendering of the current setup.
     * @param renderHints Additional hints to respect during layouting and rendering.
     * @remarks
     * If rendering is not yet possible, it will be deferred until the UI changes to be ready for rendering.
     *
     * @category Methods - Core
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.render();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.Render();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.render()
     * ```
     */
    public render(renderHints?: RenderHints): void {
        if (this.platform.canRender) {
            this._stopDeferredRender();
            const score = this.score;
            if (this._tickCache && score) {
                this._tickCache.multiBarRestInfo = this._buildMultiBarRestInfo(score);
            }
            // when font is finally loaded, start rendering
            this._hasRenderedWhileVisible = this._hasRenderedWhileVisible || this.surface.isVisible;
            this._renderer.width = this.surface.rootWidth;
            this._renderer.renderScore(this.score, this._trackIndexes, renderHints);
        } else {
            this._deferRender(renderHints);
        }
    }

    /**
     * Renders once the platform can render, with the hints of the latest call.
     */
    private _deferRender(renderHints: RenderHints | undefined): void {
        this._deferredRenderHints = renderHints;
        if (this._deferredRender !== null) {
            return;
        }
        const canRenderChanged = this.platform.canRenderChanged;
        const onCanRenderChanged = () => {
            this.render(this._deferredRenderHints);
        };
        this._deferredRender = () => canRenderChanged.off(onCanRenderChanged);
        canRenderChanged.on(onCanRenderChanged);
    }

    private _stopDeferredRender(): void {
        const stop = this._deferredRender;
        if (stop !== null) {
            this._deferredRender = null;
            this._deferredRenderHints = undefined;
            stop();
        }
    }

    /**
     * A custom cursor handler which will be used to update the cursor positions during playback.
     *
     * @category Properties - Player
     * @since 1.8.1
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.customCursorHandler = {
     *   _customAdorner: undefined,
     *   onAttach(cursors) {
     *     this._customAdorner = document.createElement('div');
     *     this._customAdorner.classList.add('cursor-adorner');
     *     cursors.cursorWrapper.element.appendChild(this._customAdorner);
     *   },
     *   onDetach(cursors) { this._customAdorner.remove(); },
     *   placeBarCursor(barCursor, beatBounds) {
     *     const barBoundings = beatBounds.barBounds.masterBarBounds;
     *     const barBounds = barBoundings.visualBounds;
     *     barCursor.setBounds(barBounds.x, barBounds.y, barBounds.w, barBounds.h);
     *   },
     *   placeBeatCursor(beatCursor, beatBounds, startBeatX) {
     *     const barBoundings = beatBounds.barBounds.masterBarBounds;
     *     const barBounds = barBoundings.visualBounds;
     *     beatCursor.transitionToX(0, startBeatX);
     *     beatCursor.setBounds(startBeatX, barBounds.y, 1, barBounds.h);
     *     this._customAdorner.style.left = startBeatX + 'px';
     *     this._customAdorner.style.top = (barBounds.y - 10) + 'px';
     *     this._customAdorner.style.width = '1px';
     *     this._customAdorner.style.height = '10px';
     *     this._customAdorner.style.transition = 'left 0ms linear'; // stop animation
     *   },
     *   transitionBeatCursor(beatCursor, beatBounds, startBeatX, endBeatX, duration, cursorMode) {
     *     this._customAdorner.style.transition = `left ${duration}ms linear`; // start animation
     *     this._customAdorner.style.left = endBeatX + 'px';
     *   }
     * }
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.CustomCursorHandler = new CustomCursorHandler();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.customCursorHandler = CustomCursorHandler();
     * ```
     */
    public get customCursorHandler(): ICursorHandler | undefined {
        return this._customCursorHandler;
    }

    public set customCursorHandler(value: ICursorHandler | undefined) {
        if (this._customCursorHandler === value) {
            return;
        }
        this._customCursorHandler = value;
        this._setCursorPlacement(value ? new CursorHandlerPlacement(value, this._binding.cursors) : null);
    }

    /**
     * Places the cursors with `value` in place of the built-in placement; `null` uses the built-in placement of
     * `player.enableAnimatedBeatCursor`. While the cursors are shown, the active placement is detached and the new
     * one attached.
     */
    private _setCursorPlacement(value: ICursorPlacement | null): void {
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

    /**
     * A custom scroll handler which will be used to handle scrolling operations during playback.
     *
     * @category Properties - Player
     * @since 1.8.0
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.customScrollHandler = {
     *   forceScrollTo(currentBeatBounds) {
     *     const scroll = api.uiFacade.getScrollContainer();
     *     api.uiFacade.scrollToY(scroll, currentBeatBounds.barBounds.masterBarBounds.realBounds.y, 0);
     *   },
     *   onBeatCursorUpdating(startBeat, endBeat, cursorMode, actualBeatCursorStartX, actualBeatCursorEndX, actualBeatCursorTransitionDuration) {
     *     const scroll = api.uiFacade.getScrollContainer();
     *     api.uiFacade.scrollToY(scroll, startBeat.barBounds.masterBarBounds.realBounds.y, 0);
     *   },
     *   [Symbol.dispose]() {}
     * };
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.CustomScrollHandler = new CustomScrollHandler();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.customScrollHandler = CustomScrollHandler();
     * ```
     */
    public customScrollHandler?: IScrollHandler;

    /**
     * The tick cache allowing lookup of midi ticks to beats.
     * @remarks
     * Gets the tick cache allowing lookup of midi ticks to beats. If the player is enabled, a midi file will be generated
     * for the loaded {@link Score} for later playback. During this generation this tick cache is filled with the
     * exact midi ticks when beats are played.
     *
     * The {@link MidiTickLookup.findBeat} method allows a lookup of the beat related to a given input midi tick.
     * The tick cache also provides the times of bars and beats in milliseconds and converts between ticks and milliseconds,
     * on the score's time axis or the one of the sync points the player uses (see {@link MidiTickLookup.tickToTime}).
     *
     * @category Properties - Player
     * @since 1.2.3
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * const lookupResult = api.tickCache.findBeat(new Set([0, 1]), 100);
     * const currentBeat = lookupResult?.beat;
     * if (currentBeat) {
     *     const beatStartMillis = api.tickCache.getBeatStartTime(currentBeat);
     * }
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * var lookupResult = api.TickCache.FindBeat(new AlphaTab.Core.EcmaScript.Set(0, 1), 100);
     * var currentBeat = lookupResult?.Beat;
     * if (currentBeat != null)
     * {
     *     var beatStartMillis = api.TickCache.GetBeatStartTime(currentBeat);
     * }
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * val lookupResult = api.tickCache.findBeat(alphaTab.core.ecmaScript.Set(0, 1), 100);
     * val currentBeat = lookupResult?.beat
     * if (currentBeat != null) {
     *     val beatStartMillis = api.tickCache.getBeatStartTime(currentBeat)
     * }
     * ```
     */
    public get tickCache(): MidiTickLookup | null {
        return this._tickCache;
    }

    /**
     * The tick cache allowing lookup of midi ticks to beats.
     * @remarks
     * In older versions of alphaTab you can access the `boundsLookup` via {@link IScoreRenderer.boundsLookup} on {@link renderer}.
     *
     * After the rendering completed alphaTab exposes via this lookup the location of the individual
     * notation elements. The lookup provides fast access to the bars and beats at a given location.
     * If the {@link CoreSettings.includeNoteBounds} option was activated also the location of the individual notes can be obtained.
     *
     * The property contains a `BoundsLookup` instance which follows a hierarchical structure that represents
     * the tree of rendered elements.
     *
     * The hierarchy is: `staffSystems > bars(1) > bars(2) > beats > notes`
     *
     * * `staffSystems` - Represent the bounds of the individual systems ("rows") where staves are contained.
     * * `bars(1)` - Represent the bounds of all bars for a particular master bar across all tracks.
     * * `bars(2)` - Represent the bounds of an individual bar of a track. The bounds on y-axis span the region of the staff and notes might exceed this bounds.
     * * `beats` - Represent the bounds of the individual beats within a track. The bounds on y-axis are equal to the bar bounds.
     * * `notes` - Represent the bounds of the individual note heads/numbers within a track.
     *
     * Each bounds hierarchy have a `visualBounds` and `realBounds`.
     *
     * * `visualBounds` - Represent the area covering all visually visible elements
     * * `realBounds` - Represents the actual bounds of the elements in this beat including whitespace areas.
     * * `noteHeadBounds` (only on `notes` level) - Represents the area of the note heads or number based on the staff
     *
     * You can check out the individual sizes and regions.
     * @category Properties - Core
     * @since 1.5.0
     */
    public get boundsLookup() {
        return this._renderer.boundsLookup;
    }

    /**
     * The alphaSynth player used for playback.
     * @remarks
     * This is the low-level API to the Midi synthesizer used for playback.
     * Gets access to the underling {@link IAlphaSynth} that is used for the audio playback.
     * @category Properties - Player
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * setupPlayerEvents(api.settings);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * SetupPlayerEvents(api.Player);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * setupPlayerEvents(api.player)
     * ```
     */
    public get player(): IAlphaSynth | null {
        return this._player.instance ? this._player : null;
    }

    /**
     * Whether the player is ready for starting the playback.
     * @remarks
     * Gets whether the synthesizer is ready for playback. The player is ready for playback when
     * all background workers are started, the audio output is initialized, a soundfont is loaded, and a song was loaded into the player as midi file.
     *
     * {@link play} works before: with the song loaded and no soundfont yet, the synthesizer plays silently, the cursor,
     * {@link playerPositionChanged} and {@link midiEventsPlayed} move in time, and the sound joins when the soundfont is loaded.
     * @category Properties - Player
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * if(api.isReadyForPlayback)) api.play();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * if(api.IsReadyForPlayback) api.Play();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * if (api.isReadyForPlayback) api.play()
     * ```
     */
    public get isReadyForPlayback(): boolean {
        return this._player.isReadyForPlayback;
    }

    /**
     * The current player state.
     * @remarks
     * Gets the current player state, meaning whether it is paused or playing.
     * @category Properties - Player
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * if(api.playerState != alphaTab.synth.PlayerState.Playing) api.play();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * if(api.PlayerState != PlayerState.Playing) api.Play();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * if (api.playerState != PlayerState.Playing) api.play()
     * ```
     */
    public get playerState(): PlayerState {
        return this._player.state;
    }

    /**
     * The current master volume as percentage (1 = 100 %).
     * @remarks
     * Gets or sets the master volume of the overall audio being played. The volume is annotated in percentage where 1.0 would be the normal volume and 0.5 only 50%.
     * At 1.0 the synthesizer plays at its reference level, a normal listening level with headroom for songs with many tracks;
     * the volume scales it linearly. Values up to 3.0 amplify the synthesizer.
     * @category Properties - Player
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.masterVolume = 0.5;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.MasterVolume = 0.5;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.masterVolume = 0.5
     * ```
     */
    public get masterVolume(): number {
        return this._player.masterVolume;
    }

    public set masterVolume(value: number) {
        this._player.masterVolume = value;
    }

    /**
     * The metronome volume as percentage (1 = 100 %).
     * @remarks
     * Gets or sets the volume of the metronome. By default the metronome is disabled but can be enabled by setting the volume different.
     * The synthesizer plays the metronome: it is not heard while {@link isSynthesizerEnabled} is `false`.
     * @category Properties - Player
     * @defaultValue `0`
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.metronomeVolume = 0.5;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.MetronomeVolume = 0.5;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.metronomeVolume = 0.5
     * ```
     */
    public get metronomeVolume(): number {
        return this._player.metronomeVolume;
    }

    public set metronomeVolume(value: number) {
        this._player.metronomeVolume = value;
    }

    /**
     * The volume of the count-in metronome ticks.
     * @remarks
     * Gets or sets the volume of the metronome during the count-in of the song. By default the count-in is disabled but can be enabled by setting the volume different.
     * The count-in has the tempo and time signature of the place where the playback starts. There is no count-in while a
     * backing track or external media drives the time.
     * @category Properties - Player
     * @since 1.1.0
     * @defaultValue `0`
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.countInVolume = 0.5;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.CountInVolume = 0.5;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.countInVolume = 0.5
     * ```
     */
    public get countInVolume(): number {
        return this._player.countInVolume;
    }

    public set countInVolume(value: number) {
        this._player.countInVolume = value;
    }

    /**
     * The midi events which will trigger the `midiEventsPlayed` event
     * @remarks
     * Gets or sets the midi events which will trigger the `midiEventsPlayed` event. With this filter set you can enable
     * that alphaTab will signal any midi events as they are played by the synthesizer. This allows reacing on various low level
     * audio playback elements like notes/rests played or metronome ticks.
     *
     * Refer to the [related guide](https://alphatab.net/docs/guides/handling-midi-events) to learn more about this feature.
     * @defaultValue `[]`
     * @category Properties - Player
     * @since 1.2.0
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.midiEventsPlayedFilter = [alphaTab.midi.MidiEventType.AlphaTabMetronome];
     * api.midiEventsPlayed.on(function(e) {
     *   for(const midi of e.events) {
     *     if(midi.isMetronome) {
     *       console.log('Metronome tick ' + midi.metronomeNumerator);
     *     }
     *   }
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.MidiEventsPlayedFilter = new MidiEventType[] { AlphaTab.Midi.MidiEventType.AlphaTabMetronome };
     * api.MidiEventsPlayed.On(e =>
     * {
     *   foreach(var midi of e.events)
     *   {
     *     if(midi is AlphaTab.Midi.AlphaTabMetronomeEvent metronome)
     *     {
     *       Console.WriteLine("Metronome tick " + metronome.MetronomeNumerator);
     *     }
     *   }
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...);
     * api.midiEventsPlayedFilter = alphaTab.collections.List<alphaTab.midi.MidiEventType>( alphaTab.midi.MidiEventType.AlphaTabMetronome )
     * api.midiEventsPlayed.on { e ->
     *   for (midi in e.events) {
     *     if(midi instanceof alphaTab.midi.AlphaTabMetronomeEvent && midi.isMetronome) {
     *       println("Metronome tick " + midi.tick);
     *     }
     *   }
     * }
     * ```
     */
    public get midiEventsPlayedFilter(): MidiEventType[] {
        return this._player.midiEventsPlayedFilter;
    }

    public set midiEventsPlayedFilter(value: MidiEventType[]) {
        this._player.midiEventsPlayedFilter = value;
    }

    /**
     * The position within the song in midi ticks. A quarter note has 960 ticks, at every tempo.
     * @remarks
     * Setting it seeks: a backing track or external media is sent the media time the sync points map the
     * tick to, and the synthesizer continues at the tick.
     * @category Properties - Player
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.tickPosition = 4000;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.TickPosition = 4000;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.tickPosition = 4000
     * ```
     */
    public get tickPosition(): number {
        return this._player.tickPosition;
    }

    public set tickPosition(value: number) {
        this._player.tickPosition = value;
    }

    /**
     * The position within the song in milliseconds
     * @remarks
     * The song's own time at the score tempo (and playback speed), in every player mode: with sync points
     * it is not the time of the backing track or external media. Setting it seeks to the tick of that
     * time; the media is sent the media time the sync points map the tick to.
     * The time is 0 at the start of the first bar; pre-beat grace notes before it play at negative times.
     * @category Properties - Player
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.timePosition = 4000;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.TimePosition = 4000;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.timePosition = 4000
     * ```
     */
    public get timePosition(): number {
        return this._player.timePosition;
    }

    public set timePosition(value: number) {
        this._player.timePosition = value;
    }

    /**
     * The total length of the song in midi ticks.
     * @category Properties - Player
     * @since 1.6.2
     */
    public get endTick(): number {
        return this._player.currentPosition.endTick;
    }

    /**
     * The total length of the song in milliseconds.
     * @remarks
     * Measured like {@link timePosition}, from the start of the first bar.
     * @category Properties - Player
     * @since 1.6.2
     */
    public get endTime(): number {
        return this._player.currentPosition.endTime;
    }

    /**
     * The range of the song that should be played.
     * @remarks
     * Gets or sets the range of the song that should be played. The range is defined in midi ticks or the whole song is played if the range is set to null
     *
     * The beats of the range are highlighted in the score, also after it is rendered again. Setting the range ends a
     * selection started by {@link highlightPlaybackRange} or by the user. Another score starts without a range.
     * @category Properties - Player
     * @defaultValue `null`
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.playbackRange = { startTick: 1000, endTick: 50000 };
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PlaybackRange = new PlaybackRange { StartTick = 1000, EndTick = 50000 };
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.playbackRange = PlaybackRange.apply {
     *     startTick = 1000
     *     endTick = 50000
     * }
     * ```
     */
    public get playbackRange(): PlaybackRange | null {
        return this._player.playbackRange;
    }

    public set playbackRange(value: PlaybackRange | null) {
        this._setPlaybackRange(value, undefined);
    }

    private _setPlaybackRange(value: PlaybackRange | null, beats: BeatRange | undefined): void {
        this._player.playbackRange = value;
        if (this._tickCache) {
            this._tickCache.playbackRange = value;
        }
        this._playbackRangeBeats = beats;
        this._selection = undefined;
        this._updateRangeHighlight();
    }

    /**
     * The current playback speed as percentage
     * @remarks
     * Controls the current playback speed as percentual value. Normal speed is 1.0 (100%) and 0.5 would be 50%.
     * @category Properties - Player
     * @defaultValue `1`
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.playbackSpeed = 0.5;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PlaybackSpeed = 0.5;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.playbackSpeed = 0.5
     * ```
     */
    public get playbackSpeed(): number {
        return this._player.playbackSpeed;
    }

    public set playbackSpeed(value: number) {
        this._player.playbackSpeed = value;
    }

    /**
     * Whether the playback should automatically restart after it finished.
     * @remarks
     * This setting controls whether the playback should automatically restart after it finished to create a playback loop.
     * @category Properties - Player
     * @defaultValue `false`
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.isLooping = true;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.IsLooping = true;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.isLooping = true
     * ```
     */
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

    /**
     * Whether the synthesizer plays the song.
     * @remarks
     * When `false`, no synthesizer is created for the song: playback needs no SoundFont, worker or audio
     * device, and the backing track or external media (if any) alone is heard. {@link playBeat} and
     * {@link playNote} still work once a SoundFont is loaded. Changing it during playback keeps the
     * position and the play state.
     *
     * Each change of {@link PlayerSettings.playerMode} sets it to the mode's value: `true` for
     * `EnabledSynthesizer`, `EnabledBackingTrackWithSynthesizer` and `EnabledExternalMediaWithSynthesizer`,
     * `false` for `EnabledBackingTrack` and `EnabledExternalMedia`; `EnabledAutomatic` counts as
     * `EnabledSynthesizer` until a score with a backing track resolves it to `EnabledBackingTrack`. It reads
     * the preset also before the player exists, and a value set then is kept when the player of that mode is
     * created.
     *
     * Delegates to {@link player} ({@link IAlphaSynth.isSynthesizerEnabled}).
     * @category Properties - Player
     * @since 1.10.0
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.isSynthesizerEnabled = false; // only the original audio is heard
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.IsSynthesizerEnabled = false;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.isSynthesizerEnabled = false
     * ```
     */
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

    /**
     * The volume of the synthesizer as percentage (1 = 100 %).
     * @remarks
     * The volume of everything the synthesizer plays (song, metronome, count-in, {@link playBeat} and
     * {@link playNote}), multiplied with {@link masterVolume}. Together with {@link mediaVolume} it sets
     * the balance between the synthesizer and the backing track or external media.
     *
     * Delegates to {@link player} ({@link IAlphaSynth.synthesizerVolume}).
     * @category Properties - Player
     * @defaultValue `1`
     * @since 1.10.0
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.synthesizerVolume = 0.5;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.SynthesizerVolume = 0.5;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.synthesizerVolume = 0.5
     * ```
     */
    public get synthesizerVolume(): number {
        return this._player.synthesizerVolume;
    }

    public set synthesizerVolume(value: number) {
        this._player.synthesizerVolume = value;
    }

    /**
     * Whether the backing track or external media takes part in the playback.
     * @remarks
     * When `false`, alphaTab pauses the media, sends it no seeks, rates or play commands and ignores its
     * time; an enabled synthesizer plays the song on its own along the same time axis (the sync points).
     * When set to `true` again, the media is sought to the media time of the current position and
     * started when playing; the position does not jump. Changing it during playback keeps the position and
     * the play state. Without a media (`EnabledSynthesizer`) it has no effect. When {@link isSynthesizerEnabled} is `false`
     * too, the song plays on without sound.
     *
     * Each change of {@link PlayerSettings.playerMode} sets it to `true`.
     *
     * Delegates to {@link player} ({@link IAlphaSynth.isMediaEnabled}).
     * @category Properties - Player
     * @defaultValue `true`
     * @since 1.10.0
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.isMediaEnabled = false; // the synthesizer plays instead of the original audio
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.IsMediaEnabled = false;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.isMediaEnabled = false
     * ```
     */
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

    /**
     * The volume of the backing track or external media as percentage (1 = 100 %).
     * @remarks
     * Applied as `masterVolume` of the backing track output or the {@link IExternalMediaHandler},
     * multiplied with {@link masterVolume}.
     *
     * Delegates to {@link player} ({@link IAlphaSynth.mediaVolume}).
     * @category Properties - Player
     * @defaultValue `1`
     * @since 1.10.0
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.mediaVolume = 0.5;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.MediaVolume = 0.5;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.mediaVolume = 0.5
     * ```
     */
    public get mediaVolume(): number {
        return this._player.mediaVolume;
    }

    public set mediaVolume(value: number) {
        this._player.mediaVolume = value;
    }

    /**
     * Whether the player gets the score's sync points.
     * @remarks
     * When `true`, the score's sync points are given to the player whenever the MIDI is generated and on
     * {@link updateSyncPoints}, in every player mode: they define the time axis the media's times are read
     * on and the synthesizer plays along. When `false`, the player gets an empty list now and on every later
     * MIDI generation, and plays at the score tempo (the timing of `EnabledSynthesizer` in 1.9). Changing
     * it applies at once.
     * @category Properties - Player
     * @defaultValue `true`
     * @since 1.10.0
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.useSyncPoints = false;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.UseSyncPoints = false;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.useSyncPoints = false
     * ```
     */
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

    /**
     * Re-creates the midi for the current score and loads it.
     * @remarks
     * This will result in the player to stop playback. Some setting changes require re-genration of the midi song.
     *
     * The loaded song starts at its beginning. alphaTab cannot keep the position itself: after an edit of the score
     * only the application knows where the position has moved to. To continue playback, remember the position and
     * the play state, set the position again in {@link midiLoaded}, and call {@link play} once this method returned,
     * as the examples show. A new handler of `midiLoaded` is called at once with the song loaded before; the handler
     * skips this call.
     * @category Methods - Player
     * @since 1.6.0
     *
     * @example
     * JavaScript
     * ```js
     * const tick = api.tickPosition; // or the tick the edit moved the position to
     * const wasPlaying = api.playerState === alphaTab.synth.PlayerState.Playing;
     * let unsubscribe = null;
     * unsubscribe = api.midiLoaded.on(() => {
     *     if (!unsubscribe) {
     *         return;
     *     }
     *     unsubscribe();
     *     api.tickPosition = tick;
     * });
     * api.loadMidiForScore();
     * if (wasPlaying) {
     *     api.play();
     * }
     * ```
     *
     * @example
     * C#
     * ```cs
     * var tick = api.TickPosition;
     * var wasPlaying = api.PlayerState == PlayerState.Playing;
     * Action? unsubscribe = null;
     * unsubscribe = api.MidiLoaded.On(e =>
     * {
     *     if (unsubscribe == null)
     *     {
     *         return;
     *     }
     *     unsubscribe();
     *     api.TickPosition = tick;
     * });
     * api.LoadMidiForScore();
     * if (wasPlaying)
     * {
     *     api.Play();
     * }
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val tick = api.tickPosition
     * val wasPlaying = api.playerState == PlayerState.Playing
     * var unsubscribe: (() -> Unit)? = null
     * unsubscribe = api.midiLoaded.on { _ ->
     *     val u = unsubscribe ?: return@on
     *     u()
     *     api.tickPosition = tick
     * }
     * api.loadMidiForScore()
     * if (wasPlaying) {
     *     api.play()
     * }
     * ```
     */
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
        this._syncPoints = syncPoints;

        this._onMidiLoad(midiFile);

        const player = this._player;
        player.midiTickShift = handler.tickShift;
        player.midiTimeShift = tickCache.timeShift;
        this._midiPlayer = player.instance;
        player.loadMidiFile(midiFile);
        player.loadBackingTrack(score);
        // a `midiLoaded` handler may have changed them
        player.updateSyncPoints(this._syncPoints);
        player.applyTranspositionPitches(generator.transpositionPitches);
    }

    /**
     * Gives the player and the tick cache the same sync points.
     */
    private _applySyncPoints(syncPoints: BackingTrackSyncPoint[]) {
        this._syncPoints = syncPoints;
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

    /**
     * Triggers an update of the sync points for the current score after modification within the data model
     * @remarks
     * The player gets the sync points in every player mode; with {@link useSyncPoints} set to `false` it gets none.
     *
     * While a backing track or external media plays, the media keeps its time and the position moves to the tick
     * the media time has on the new sync points. Otherwise, also while the synthesizer plays without a media, the
     * position stays and the media is sent to the new media time of the position. {@link useSyncPoints} follows the
     * same rule.
     * @category Methods - Player
     * @since 1.6.0
     */
    public updateSyncPoints() {
        if (!this.score || !this._useSyncPoints) {
            return;
        }

        this._applySyncPoints(MidiFileGenerator.generateSyncPoints(this.score!));
    }

    /**
     * Changes the volume of the given tracks.
     * @param tracks The tracks for which the volume should be changed.
     * @param volume The factor applied on top of the notated volume of the tracks: `1` (the default) plays them at
     * their notated volume, `0` silences them, values above `1` make them louder.
     *
     * @remarks
     * This will result in a volume change of the primary and secondary midi channel that the track uses for playback.
     * If the track shares the channels with another track, all related tracks will be changed as they cannot be distinguished.
     * All tracks with a single percussion staff share one channel; the last call wins.
     *
     * The factor stays when the MIDI or the SoundFont of the same score is loaded again, for example by
     * {@link loadMidiForScore}, and when the player changes. It can be set before a player exists. A new score starts
     * with the factor `1` for its tracks, before {@link scoreLoaded} fires, so a factor set in `scoreLoaded` applies to
     * it. The same applies to {@link changeTrackProgram}, {@link changeTrackBalance}, {@link changeTrackSolo},
     * {@link changeTrackMute} and {@link changeTrackTranspositionPitch}: a new score starts with its own instruments and
     * balance and without solo, mute and live transposition.
     * @category Methods - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.changeTrackVolume([api.score.tracks[0], api.score.tracks[1]], 1.5);
     * api.changeTrackVolume([api.score.tracks[2]], 0.5);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.ChangeTrackVolume(new Track[] { api.Score.Tracks[0], api.Score.Tracks[1] }, 1.5);
     * api.ChangeTrackVolume(new Track[] { api.Score.Tracks[2] }, 0.5);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...);
     * api.changeTrackVolume(alphaTab.collections.List<alphaTab.model.Track>(api.score.tracks[0], api.score.tracks[1]), 1.5);
     * api.changeTrackVolume(alphaTab.collections.List<alphaTab.model.Track>(api.score.tracks[2]), 0.5);
     * ```
     */
    public changeTrackVolume(tracks: Track[], volume: number): void {
        for (const track of tracks) {
            this._player.setChannelVolume(track.playbackInfo.primaryChannel, volume);
            this._player.setChannelVolume(track.playbackInfo.secondaryChannel, volume);
        }
    }

    /**
     * Plays the given tracks with another instrument while the song plays, without changing the song.
     * @param tracks The tracks for which the instrument should be changed.
     * @param program The MIDI program (0-127) the tracks play with, on percussion tracks the drum kit, or `null` to play
     * the instruments of the song again.
     *
     * @remarks
     * The program replaces every instrument and bank the tracks have in the song, from the next note on. Tracks without
     * percussion play it from bank 0 of the SoundFont. The data model does not change: files exported from the score keep
     * the instruments of the song, and {@link exportAudio} uses only {@link AudioExportOptions.trackProgram}.
     * {@link playBeat} and {@link playNote} play with the program.
     *
     * With a SoundFont of compressed samples (SF3), notes of a new instrument stay silent until its samples are decoded.
     *
     * The primary and secondary MIDI channel of the tracks change. Tracks sharing a channel, like all tracks with a
     * single percussion staff, change together; the last call wins. The program stays as described at
     * {@link changeTrackVolume}; a new score starts with its own instruments.
     * @category Methods - Player
     * @since 1.10.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.changeTrackProgram([api.score.tracks[0]], 30); // distortion guitar
     * api.changeTrackProgram([api.score.tracks[0]], null); // as in the song
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.ChangeTrackProgram(new Track[] { api.Score.Tracks[0] }, 30); // distortion guitar
     * api.ChangeTrackProgram(new Track[] { api.Score.Tracks[0] }, null); // as in the song
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...);
     * api.changeTrackProgram(alphaTab.collections.List<alphaTab.model.Track>(api.score.tracks[0]), 30.0); // distortion guitar
     * api.changeTrackProgram(alphaTab.collections.List<alphaTab.model.Track>(api.score.tracks[0]), null); // as in the song
     * ```
     */
    public changeTrackProgram(tracks: Track[], program: number | null): void {
        for (const track of tracks) {
            this._player.setChannelProgram(track.playbackInfo.primaryChannel, program);
            this._player.setChannelProgram(track.playbackInfo.secondaryChannel, program);
        }
    }

    /**
     * Moves the given tracks to the left or right while the song plays, without changing the song.
     * @param tracks The tracks for which the balance should be changed.
     * @param balance The balance the tracks play with: `0` is left, `8` the center, `16` right, like
     * {@link PlaybackInformation.balance}. `null` plays the balance of the song again.
     *
     * @remarks
     * The balance replaces every balance the tracks have in the song; sounding notes move at once. The data model does
     * not change: files exported from the score keep the balance of the song, and {@link exportAudio} uses only
     * {@link AudioExportOptions.trackBalance}. {@link playBeat} and {@link playNote} play with the balance.
     *
     * The primary and secondary MIDI channel of the tracks change. Tracks sharing a channel, like all tracks with a
     * single percussion staff, change together; the last call wins. The balance stays as described at
     * {@link changeTrackVolume}; a new score starts with its own balance.
     * @category Methods - Player
     * @since 1.10.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.changeTrackBalance([api.score.tracks[0]], 0); // left
     * api.changeTrackBalance([api.score.tracks[0]], null); // as in the song
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.ChangeTrackBalance(new Track[] { api.Score.Tracks[0] }, 0); // left
     * api.ChangeTrackBalance(new Track[] { api.Score.Tracks[0] }, null); // as in the song
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...);
     * api.changeTrackBalance(alphaTab.collections.List<alphaTab.model.Track>(api.score.tracks[0]), 0.0); // left
     * api.changeTrackBalance(alphaTab.collections.List<alphaTab.model.Track>(api.score.tracks[0]), null); // as in the song
     * ```
     */
    public changeTrackBalance(tracks: Track[], balance: number | null): void {
        for (const track of tracks) {
            this._player.setChannelBalance(track.playbackInfo.primaryChannel, balance);
            this._player.setChannelBalance(track.playbackInfo.secondaryChannel, balance);
        }
    }

    /**
     * Changes the given tracks to be played solo or not.
     * @param tracks The list of tracks to play solo or not.
     * @param solo If set to true, the tracks will be added to the solo list. If false, they are removed.
     *
     * @remarks
     * If any track is set to solo, all other tracks are muted, unless they are also flagged as solo.
     * This will result in a solo playback of the primary and secondary midi channel that the track uses for playback.
     * If the track shares the channels with another track, all related tracks will be played as they cannot be distinguished.
     * All tracks with a single percussion staff share one channel; the last call wins.
     *
     * The solo state stored in a file ({@link PlaybackInformation.isSolo}) is not applied to the playback. A new score
     * starts without solo; the state stays as described at {@link changeTrackVolume}.
     * @category Methods - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.changeTrackSolo([api.score.tracks[0], api.score.tracks[1]], true);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.ChangeTrackSolo(new Track[] { api.Score.Tracks[0], api.Score.Tracks[1] }, true);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.changeTrackSolo(alphaTab.collections.List<alphaTab.model.Track>(api.score.tracks[0], api.score.tracks[1]), true);
     * ```
     */
    public changeTrackSolo(tracks: Track[], solo: boolean): void {
        for (const track of tracks) {
            this._player.setChannelSolo(track.playbackInfo.primaryChannel, solo);
            this._player.setChannelSolo(track.playbackInfo.secondaryChannel, solo);
        }
    }

    /**
     * Changes the given tracks to be muted or not.
     * @param tracks The list of track to mute or unmute.
     * @param mute If set to true, the tracks will be muted. If false they are unmuted.
     *
     * @remarks
     * This will result in a muting of the primary and secondary midi channel that the track uses
     * for playback. If the track shares the channels with another track, all tracks will be muted as during playback they cannot be distinguished.
     * All tracks with a single percussion staff share one channel; the last call wins.
     *
     * The mute state stored in a file ({@link PlaybackInformation.isMute}) is not applied to the playback. A new score
     * starts without mute; the state stays as described at {@link changeTrackVolume}.
     * @category Methods - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.changeTrackMute([api.score.tracks[0], api.score.tracks[1]], true);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.ChangeTrackMute(new Track[] { api.Score.Tracks[0], api.Score.Tracks[1] }, true);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.changeTrackMute(alphaTab.collections.List<alphaTab.model.Track>(api.score.tracks[0], api.score.tracks[1]), true);
     * ```
     */
    public changeTrackMute(tracks: Track[], mute: boolean): void {
        for (const track of tracks) {
            this._player.setChannelMute(track.playbackInfo.primaryChannel, mute);
            this._player.setChannelMute(track.playbackInfo.secondaryChannel, mute);
        }
    }

    /**
     * Changes the pitch transpose applied to the given tracks.
     * @param tracks The list of tracks to change.
     * @param semitones The number of semitones to apply as pitch offset.
     *
     * @remarks
     * These pitches are additional to the ones applied to the song via the settings and data model and allows a more live-update via a UI.
     * Percussion tracks are not transposed.
     * @category Methods - Player
     * @since 1.4.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.changeTrackTranspositionPitch([api.score.tracks[0], api.score.tracks[1]], 3);
     * api.changeTrackTranspositionPitch([api.score.tracks[2]], 2);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.ChangeTrackTranspositionPitch(new Track[] { api.Score.Tracks[0], api.Score.Tracks[1] }, 3);
     * api.ChangeTrackTranspositionPitch(new Track[] { api.Score.Tracks[2] }, 3);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...);
     * api.changeTrackTranspositionPitch(alphaTab.collections.List<alphaTab.model.Track>(api.score.tracks[0], api.score.tracks[1]), 3);
     * api.changeTrackTranspositionPitch(alphaTab.collections.List<alphaTab.model.Track>(api.score.tracks[2]), 2);
     * ```
     */
    public changeTrackTranspositionPitch(tracks: Track[], semitones: number): void {
        for (const track of tracks) {
            this._player.setChannelTranspositionPitch(track.playbackInfo.primaryChannel, semitones);
            this._player.setChannelTranspositionPitch(track.playbackInfo.secondaryChannel, semitones);
        }
    }

    /**
     * Starts the playback of the current song.
     * @remarks
     * The song must be loaded into the player. In synthesizer mode a SoundFont is not needed to start: until one is loaded
     * the playback is silent while the cursor, {@link playerPositionChanged} and {@link midiEventsPlayed} move in time, also
     * when the browser keeps the audio context suspended. The sound joins at the current position when the SoundFont is loaded.
     * @returns true if the playback was started, otherwise false. Reasons for not starting can be that the player is not ready or already playing.
     * @category Methods - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.play();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.Play();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.play()
     * ```
     */
    public play(): boolean {
        return this._player.play();
    }

    /**
     * Pauses the playback of the current song.
     * @category Methods - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.pause();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.Pause();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.pause();
     * ```
     */
    public pause(): void {
        this._player.pause();
    }

    /**
     * Toggles between play/pause depending on the current player state.
     * @remarks
     * If the player was playing, it will pause. If it is paused, it will initiate a play.
     * @category Methods - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.playPause();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PlayPause();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.playPause()
     * ```
     */
    public playPause(): void {
        this._player.playPause();
    }

    /**
     * Stops the playback of the current song, and moves the playback position back to the start.
     * @remarks
     * If a dedicated playback range is selected, it will move the playback position to the start of this range, not the whole song.
     * @category Methods - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.stop();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.Stop();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.stop()
     * ```
     */
    public stop(): void {
        this._player.stop();
    }

    /**
     * Triggers the play of the given beat.
     * @param beat the single beat to play
     * @remarks
     * This method can be used in applications when individual beats need to be played for lesson or editor style purposes.
     * The beat plays once, mixed on top of any ongoing playback, which keeps playing: the player state, the playback
     * position, the cursor and the played MIDI events of the song do not change. Call `pause()` first to silence the
     * song while the beat plays.
     *
     * The beat sounds as in the song: with the latest instrument change up to the beat in its staff and voice, the master
     * volume, the track volume, the track transposition and the playback speed. Track mute and solo, the metronome and
     * the count-in do not apply. A new `playBeat`/`playNote` replaces a beat that is still sounding. The beat plays in
     * every player mode once a sound font is loaded; in backing-track and external-media mode load one with
     * `loadSoundFont`. Without a sound font nothing plays and a warning is logged.
     *
     * alphaTab keeps the resources for these sounds between calls and releases them
     * `player.oneTimeSynthesizerIdleTimeoutInMilliseconds` after the last call, or on `releaseOneTimeSynthesizer()`.
     * @category Methods - Player
     * @since 1.1.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.playBeat(api.score.tracks[0].staves[0].bars[0].voices[0].beats[0]);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PlayBeat(api.Score.Tracks[0].Staves[0].Bars[0].Voices[0].Beats[0]);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.playBeat(api.score.tracks[0].staves[0].bars[0].voices[0].beats[0])
     * ```
     */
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

    /**
     * Triggers the play of the given note.
     * @param note the single note to play
     * @remarks
     * This method can be used in applications when individual notes need to be played for lesson or editor style purposes.
     * The note plays once, mixed on top of any ongoing playback, which keeps playing: the player state, the playback
     * position, the cursor and the played MIDI events of the song do not change. Call `pause()` first to silence the
     * song while the note plays.
     *
     * The note sounds as in the song: with the master volume, the track volume, the track transposition and the
     * playback speed. Track mute and solo, the metronome and the count-in do not apply. A new `playBeat`/`playNote`
     * replaces a note that is still sounding. The note plays in every player mode once a sound font is loaded; in
     * backing-track and external-media mode load one with `loadSoundFont`. Without a sound font nothing plays and a
     * warning is logged.
     *
     * alphaTab keeps the resources for these sounds between calls and releases them
     * `player.oneTimeSynthesizerIdleTimeoutInMilliseconds` after the last call, or on `releaseOneTimeSynthesizer()`.
     * @category Methods - Player
     * @since 1.1.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.playNote(api.score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0]);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PlayNote(api.Score.Tracks[0].Staves[0].Bars[0].Voices[0].Beats[0].Notes[0]);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.playNote(api.score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0]);
     * ```
     */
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

    /**
     * Releases the resources `playBeat` and `playNote` keep between calls.
     * @remarks
     * Releases the resources `playBeat` and `playNote` keep between calls. In `EnabledBackingTrack` and
     * `EnabledExternalMedia` this includes the audio output used for these previews; in
     * `EnabledBackingTrackWithSynthesizer` and `EnabledExternalMediaWithSynthesizer` only their synthesizer is
     * released, and the audio output keeps playing the song. A beat that is still sounding may stop. The next
     * `playBeat`/`playNote` creates them again and needs a few hundred milliseconds longer in backing-track and
     * external-media mode.
     *
     * alphaTab also releases them on its own once `player.oneTimeSynthesizerIdleTimeoutInMilliseconds` passed after
     * the last `playBeat`/`playNote`.
     *
     * Delegates to {@link player} ({@link IAlphaSynth.releaseOneTimeSynthesizer}).
     * @category Methods - Player
     * @since 1.10.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.releaseOneTimeSynthesizer();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.ReleaseOneTimeSynthesizer();
     * ```
     *
     * @example
     * Android
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.releaseOneTimeSynthesizer()
     * ```
     */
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
                this._defaultScrollHandler = this._createContinuousScrollHandler();
                break;
            case ScrollMode.OffScreen:
                if (isVertical) {
                    this._defaultScrollHandler = new VerticalOffScreenScrollHandler<TSettings>(this);
                } else {
                    this._defaultScrollHandler = new HorizontalOffScreenScrollHandler<TSettings>(this);
                }
                break;

            case ScrollMode.Smooth:
                if (isVertical) {
                    this._defaultScrollHandler = new VerticalSmoothScrollHandler<TSettings>(this);
                } else {
                    this._defaultScrollHandler = new HorizontalSmoothScrollHandler<TSettings>(this);
                }
                break;
        }
    }

    private _createContinuousScrollHandler(): IScrollHandler {
        if (this._scrollHandlerVertical) {
            return new VerticalContinuousScrollHandler<TSettings>(this);
        }
        return new HorizontalContinuousScrollHandler<TSettings>(this);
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

    /**
     * Initiates a scroll to the cursor.
     * @remarks
     * The cursor follows a seek a moment later. To show a place right after a seek, use {@link scrollToBeat}.
     *
     * With {@link ScrollMode.Off} and no {@link customScrollHandler} nothing scrolls.
     * @since 1.2.3
     * @category Methods - Player
     */
    public scrollToCursor() {
        // the bounds of the cursor are those of the previous layout until it is placed again
        const currentBeat = this._currentBeat;
        const currentBounds = currentBeat ? this.boundsLookup?.findBeat(currentBeat.beat) : null;
        const beatBounds = currentBounds ?? this._currentBeatBounds;
        if (beatBounds) {
            const handler = this.customScrollHandler ?? this._defaultScrollHandler;
            if (handler) {
                handler.forceScrollTo(beatBounds);
            }
        }
    }

    /**
     * Scrolls to a beat, independent of the player, the playback position and the cursor.
     * @param beat The beat to show.
     * @returns `true` if the beat or its bar is displayed, `false` if there is nothing to scroll to: the score is not
     * rendered yet or the bar is outside of {@link DisplaySettings.startBar} and {@link DisplaySettings.barCount}.
     * @remarks
     * The beat is shown where the {@link PlayerSettings.scrollMode} shows the played beat, including
     * {@link PlayerSettings.scrollOffsetX} and {@link PlayerSettings.scrollOffsetY}. {@link ScrollMode.OffScreen}
     * scrolls only if the bar is not fully visible, {@link ScrollMode.Off} scrolls like {@link ScrollMode.Continuous}.
     * A {@link customScrollHandler} gets a call of `forceScrollTo` instead.
     *
     * A beat which is not displayed itself, because its track is not shown or a multi-bar rest contains it, scrolls to
     * its bar. While the song plays, the next played beat scrolls back to the cursor.
     * @since 1.10.0
     * @category Methods - Player
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * // the first beat of bar 17
     * api.scrollToBeat(api.tracks[0].staves[0].bars[16].voices[0].beats[0]);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * // the first beat of bar 17
     * api.ScrollToBeat(api.Tracks[0].Staves[0].Bars[16].Voices[0].Beats[0]);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * // the first beat of bar 17
     * api.scrollToBeat(api.tracks[0].staves[0].bars[16].voices[0].beats[0])
     * ```
     */
    public scrollToBeat(beat: Beat): boolean {
        const beatBounds = this.boundsLookup?.findBeat(beat) ?? this._barAsBeatBounds(beat);
        if (!beatBounds) {
            return false;
        }
        const handler = this.customScrollHandler ?? this._defaultScrollHandler ?? this._createContinuousScrollHandler();
        handler.forceScrollTo(beatBounds);
        return true;
    }

    /**
     * The bounds of the displayed bar, or multi-bar rest, containing `beat`.
     */
    private _barAsBeatBounds(beat: Beat): BeatBounds | null {
        const cache = this.boundsLookup;
        if (!cache) {
            return null;
        }
        const barIndex = beat.voice.bar.index;
        let masterBarBounds = cache.findMasterBarByIndex(barIndex);
        const multiBarRestInfo = this._tickCache?.multiBarRestInfo;
        if (!masterBarBounds && multiBarRestInfo) {
            for (const [firstIndex, additionalIndexes] of multiBarRestInfo) {
                if (barIndex > firstIndex && barIndex <= firstIndex + additionalIndexes.length) {
                    masterBarBounds = cache.findMasterBarByIndex(firstIndex);
                }
            }
        }
        if (!masterBarBounds || masterBarBounds.bars.length === 0) {
            return null;
        }

        const barBounds = masterBarBounds.bars[0];
        const beatBounds = new BeatBounds();
        beatBounds.beat = beat;
        beatBounds.barBounds = barBounds;
        beatBounds.visualBounds = barBounds.visualBounds;
        beatBounds.realBounds = barBounds.realBounds;
        beatBounds.onNotesX = barBounds.realBounds.x;
        return beatBounds;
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

    /**
     * This event is fired when the played beat changed.
     *
     * @remarks
     * It fires together with the update of the cursor: not for bars which are not displayed (see
     * {@link DisplaySettings.startBar}), and in a hidden browser tab not before the tab is visible again.
     * {@link playerPositionChanged} and {@link midiEventsPlayed} fire in both cases.
     *
     * @eventProperty
     * @category Events - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.playedBeatChanged.on((beat) => {
     *     updateFretboard(beat);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PlayedBeatChanged.On(beat =>
     * {
     *     UpdateFretboard(beat);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.playedBeatChanged.on { beat ->
     *     updateFretboard(beat)
     * }
     * ```
     *
     */
    public readonly playedBeatChanged: IEventEmitterOfT<Beat>;
    private _onPlayedBeatChanged(beat: Beat): void {
        if (this._isDestroyed) {
            return;
        }
        (this.playedBeatChanged as EventEmitterOfT<Beat>).trigger(beat);
        this.platform.triggerEvent('playedBeatChanged', beat);
    }

    /**
     * This event is fired when the currently active beats across all tracks change.
     *
     * @remarks
     * Unlike the {@link playedBeatChanged} event this event contains the beats of all tracks and voices independent of them being rendered.
     * It fires together with {@link playedBeatChanged}, so not for bars which are not displayed.
     *
     * @eventProperty
     * @category Events - Player
     * @since 1.2.3
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.activeBeatsChanged.on(args => {
     *    updateHighlights(args.activeBeats);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.ActiveBeatsChanged.On(args =>
     * {
     *     UpdateHighlights(args.ActiveBeats);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.activeBeatsChanged.on { args ->
     *     updateHighlights(args.activeBeats)
     * }
     * ```
     *
     */
    public readonly activeBeatsChanged: IEventEmitterOfT<ActiveBeatsChangedEventArgs>;

    private _onActiveBeatsChanged(e: ActiveBeatsChangedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }
        (this.activeBeatsChanged as EventEmitterOfT<ActiveBeatsChangedEventArgs>).trigger(e);
        this.platform.triggerEvent('activeBeatsChanged', e);
    }

    private _isBeatMouseDown: boolean = false;
    private _pressedNote?: Note;
    /**
     * The beat of a press which is a click until it reaches another beat.
     */
    private _pressedBeat?: Beat;
    /**
     * The highlighted beats which are not applied as playback range.
     */
    private _selection?: BeatRange;
    /**
     * The beats the playback range was applied from, in order.
     */
    private _playbackRangeBeats?: BeatRange;

    /**
     * This event is fired whenever a the user presses the mouse button on a beat.
     * @eventProperty
     * @category Events - Player
     * @since 0.9.7
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.beatMouseDown.on((beat) => {
     *     startSelectionOnBeat(beat);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.BeatMouseDown.On(beat =>
     * {
     *     StartSelectionOnBeat(args);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.beatMouseDown.on { beat ->
     *     startSelectionOnBeat(args)
     * }
     * ```
     */
    public readonly beatMouseDown: IEventEmitterOfT<Beat> = new EventEmitterOfT<Beat>();

    /**
     * This event is fired whenever the user moves the mouse over a beat after the user already pressed the button on a beat.
     * @eventProperty
     * @category Events - Player
     * @since 0.9.7
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.beatMouseMove.on((beat) => {
     *     expandSelectionToBeat(beat);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.BeatMouseMove.On(beat =>
     * {
     *     ExpandSelectionToBeat(beat);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.beatMouseMove.on { beat ->
     *     expandSelectionToBeat(beat)
     * }
     * ```
     */
    public readonly beatMouseMove: IEventEmitterOfT<Beat> = new EventEmitterOfT<Beat>();

    /**
     * This event is fired whenever the user releases the mouse after a mouse press on a beat.
     * @remarks
     * This event is fired regardless of whether the mouse was released on a beat.
     * The parameter is null if the mouse was released somewhere beside the beat.
     *
     * @eventProperty
     * @category Events - Player
     * @since 0.9.7
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.beatMouseUp.on((beat) => {
     *     hideSelection(beat);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.BeatMouseUp.On(beat =>
     * {
     *     HideSelection(beat);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.beatMouseUp.on { beat ->
     *     hideSelection(beat)
     * }
     * ```
     */
    public readonly beatMouseUp: IEventEmitterOfT<Beat | null> = new EventEmitterOfT<Beat | null>();

    /**
     * This event is fired whenever a the user presses the mouse button on a note head/number.
     * @remarks
     * This event is fired whenever a the user presses the mouse button on a note.
     * It is only fired if {@link CoreSettings.includeNoteBounds} was set to `true` because
     * only then this hit detection can be done. A click on a note is considered if the note head or the note number on tabs are clicked as documented in {@link boundsLookup}.
     *
     * @eventProperty
     * @category Events - Player
     * @since 1.2.3
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.noteMouseDown.on((note) => {
     *     api.playNote(note);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.NoteMouseDown.On(note =>
     * {
     *     api.PlayNote(note);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.noteMouseDown.on { note ->
     *     api.playNote(note)
     * }
     * ```
     *
     */
    public readonly noteMouseDown: IEventEmitterOfT<Note> = new EventEmitterOfT<Note>();

    /**
     * This event is fired whenever the user moves the mouse over a note after the user already pressed the button on a note.
     * @remarks
     * This event is fired whenever the user moves the mouse over a note after the user already pressed the button on a note.
     * It is only fired if {@link CoreSettings.includeNoteBounds} was set to `true` because
     * only then this hit detection can be done. A click on a note is considered if the note head or the note number on tabs are clicked as documented in {@link boundsLookup}
     *
     * @eventProperty
     * @category Events - Player
     * @since 1.2.3
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.noteMouseMove.on((note) => {
     *     changeNote(note)
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.NoteMouseMove.On(note =>
     * {
     *     ChangeNote(note);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.noteMouseMove.on { note ->
     *     changeNote(note)
     * }
     * ```
     *
     */
    public readonly noteMouseMove: IEventEmitterOfT<Note> = new EventEmitterOfT<Note>();

    /**
     * This event is fired whenever the user releases the mouse after a mouse press on a note.
     * @remarks
     * This event is fired whenever a the user presses the mouse button on a note.
     * This event is fired regardless of whether the mouse was released on a note.
     * The parameter is null if the mouse was released somewhere beside the note.
     * It is only fired if {@link CoreSettings.includeNoteBounds} was set to `true` because
     * only then this hit detection can be done. A click on a note is considered if the note head or the note number on tabs are clicked as documented in the {@link boundsLookup}.
     *
     * @eventProperty
     * @category Events - Player
     * @since 1.2.3
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.noteMouseUp.on((note) => {
     *     api.playNote(note);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.NoteMouseUp.On(note =>
     * {
     *     api.PlayNote(note);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.noteMouseUp.on { note ->
     *     api.playNote(note)
     * }
     * ```
     *
     */
    public readonly noteMouseUp: IEventEmitterOfT<Note | null> = new EventEmitterOfT<Note | null>();

    /**
     * This event is fired when the user clicks or taps a beat: a press and release that did not start a selection of a playback range and was not
     * cancelled. The beat is the one that was pressed. Holding a finger or pen to select is no click.
     * @eventProperty
     * @internal web
     * @category Events - Player
     * @since 1.10.0
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.BeatClicked.On(beat => api.PlayBeat(beat));
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.beatClicked.on { beat -> api.playBeat(beat) }
     * ```
     */
    public readonly beatClicked: IEventEmitterOfT<Beat> = new EventEmitterOfT<Beat>();

    /**
     * This event is fired when the user clicks or taps a note, after {@link beatClicked}. The note is the one that was pressed. It is only fired if
     * {@link CoreSettings.includeNoteBounds} is enabled.
     * @eventProperty
     * @internal web
     * @category Events - Player
     * @since 1.10.0
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.NoteClicked.On(note => api.PlayNote(note));
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.noteClicked.on { note -> api.playNote(note) }
     * ```
     */
    public readonly noteClicked: IEventEmitterOfT<Note> = new EventEmitterOfT<Note>();

    private get _hasCursor() {
        return this.settings.player.playerMode !== PlayerMode.Disabled && this.settings.player.enableCursor;
    }

    private _onBeatMouseDown(originalEvent: SurfacePointerEventArgs, beat: Beat): void {
        if (this._isDestroyed) {
            return;
        }

        this._pressedBeat = beat;
        this._isBeatMouseDown = true;
        (this.beatMouseDown as EventEmitterOfT<Beat>).trigger(beat);
        this.platform.triggerEvent('beatMouseDown', beat, originalEvent.nativeEvent);
    }

    private _onNoteMouseDown(originalEvent: SurfacePointerEventArgs, note: Note): void {
        if (this._isDestroyed) {
            return;
        }

        this._pressedNote = note;
        (this.noteMouseDown as EventEmitterOfT<Note>).trigger(note);
        this.platform.triggerEvent('noteMouseDown', note, originalEvent.nativeEvent);
    }

    private _onBeatMouseMove(originalEvent: SurfacePointerEventArgs, beat: Beat): void {
        if (this._isDestroyed) {
            return;
        }

        if (this._hasCursor && this.settings.player.enablePlaybackRangeSelection) {
            // without both, the selection of this press was cancelled or applied
            const startBeat = this._pressedBeat ?? this._selection?.startBeat;
            const isSelected = !this._pressedBeat && this._selection?.endBeat === beat;
            if (startBeat && startBeat !== beat && !isSelected) {
                this.highlightPlaybackRange(startBeat, beat);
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
            let seekBeat: Beat | null = beat;
            if (this.settings.player.enablePlaybackRangeSelection) {
                if (!this._pressedBeat) {
                    this.applyPlaybackRangeFromHighlight();
                    seekBeat = null;
                } else if (this.settings.player.resetPlaybackRangeOnClick) {
                    this.playbackRange = null;
                    seekBeat = this._pressedBeat;
                }
            }

            if (seekBeat && this.settings.player.enableSeekToClick) {
                this._seekToBeat(seekBeat);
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

        // clamp to playback range
        let beatTick = this._getBeatStart(tickCache, beat);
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

    private _getBeatStart(tickCache: MidiTickLookup, beat: Beat): number {
        const beatStart = tickCache.getRelativeBeatPlaybackRange(beat)?.startTick ?? beat.playbackStart;
        return tickCache.getMasterBarStart(beat.voice.bar.masterBar) + beatStart;
    }

    private _onNoteMouseUp(originalEvent: SurfacePointerEventArgs, note: Note | null): void {
        if (this._isDestroyed) {
            return;
        }

        (this.noteMouseUp as EventEmitterOfT<Note | null>).trigger(note);
        this.platform.triggerEvent('noteMouseUp', note, originalEvent.nativeEvent);
    }

    private _onClick(beat: Beat, note: Note | undefined): void {
        if (this._isDestroyed) {
            return;
        }

        (this.beatClicked as EventEmitterOfT<Beat>).trigger(beat);
        if (note && !this._isDestroyed) {
            (this.noteClicked as EventEmitterOfT<Note>).trigger(note);
        }
    }

    private _setupClickHandling(): void {
        const surface = this.surface;
        surface.pointerPressed.on(e => {
            if (this.settings.player.enablePlaybackRangeSelection || this.settings.player.enableSeekToClick) {
                e.preventDefault();
            }
            this._isBeatMouseDown = false;
            this._pressedNote = undefined;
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

                if (this._pressedNote) {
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
            // a selection started by this press took the pressed beat over
            const clickedBeat = e.canClick ? this._pressedBeat : undefined;
            const clickedNote = this._pressedNote;
            try {
                this._onBeatMouseUp(e, beat);

                if (this._pressedNote) {
                    if (beat) {
                        const note = this._renderer.boundsLookup?.getNoteAtPos(beat, e.x, e.y) ?? null;
                        this._onNoteMouseUp(e, note);
                    } else {
                        this._onNoteMouseUp(e, null);
                    }
                }

                if (clickedBeat) {
                    this._onClick(clickedBeat, clickedNote);
                }
            } finally {
                this._isBeatMouseDown = false;
                this._pressedNote = undefined;
            }
        });
    }

    /**
     * Places the highlight markers at the specified start and end-beat range.
     * @param startBeat The start beat where the selection should start
     * @param endBeat The end beat where the selection should end.
     *
     * @remarks
     * This starts a selection: the markers show the given beats instead of the {@link playbackRange}, which does not
     * change. The selection stays, also across renders, until it is applied with {@link applyPlaybackRangeFromHighlight},
     * cancelled with {@link clearPlaybackRangeHighlight} or replaced by setting {@link playbackRange}. The markers show
     * nothing if both beats are the same.
     *
     * This method can be used when building custom selection systems (e.g. having draggable handles).
     *
     * @category Methods - Player
     * @since 1.8.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * const startBeat = api.score.tracks[0].staves[0].bars[0].voices[0].beats[0];
     * const endBeat = api.score.tracks[0].staves[0].bars[3].voices[0].beats[0];
     * api.highlightPlaybackRange(startBeat, endBeat);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.ChangeTrackVolume(new Track[] { api.Score.Tracks[0], api.Score.Tracks[1] }, 1.5);
     * api.ChangeTrackVolume(new Track[] { api.Score.Tracks[2] }, 0.5);
     * var startBeat = api.Score.Tracks[0].Staves[0].Bars[0].Voices[0].Beats[0];
     * var endBeat = api.Score.Tracks[0].Staves[0].Bars[3].Voices[0].Beats[0];
     * api.HighlightPlaybackRange(startBeat, endBeat);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * val startBeat = api.score.tracks[0].staves[0].bars[0].voices[0].beats[0]
     * val endBeat = api.score.tracks[0].staves[0].bars[3].voices[0].beats[0]
     * api.highlightPlaybackRange(startBeat, endBeat)
     * ```
     */
    public highlightPlaybackRange(startBeat: Beat, endBeat: Beat) {
        this._pressedBeat = undefined;
        this._selection = { startBeat, endBeat };
        this._updateRangeHighlight();
    }

    /**
     * Applies the current selection as playback range.
     *
     * @remarks
     * Sets {@link playbackRange} to the beats selected by {@link highlightPlaybackRange}, keeps them highlighted and
     * moves the playback position to the first one. Without a selection nothing happens.
     *
     * This method can be used when building custom selection systems (e.g. having draggable handles).
     *
     * @category Methods - Player
     * @since 1.8.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * const startBeat = api.score.tracks[0].staves[0].bars[0].voices[0].beats[0];
     * const endBeat = api.score.tracks[0].staves[0].bars[3].voices[0].beats[0];
     * api.highlightPlaybackRange(startBeat, endBeat);
     * api.applyPlaybackRangeFromHighlight();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.ChangeTrackVolume(new Track[] { api.Score.Tracks[0], api.Score.Tracks[1] }, 1.5);
     * api.ChangeTrackVolume(new Track[] { api.Score.Tracks[2] }, 0.5);
     * var startBeat = api.Score.Tracks[0].Staves[0].Bars[0].Voices[0].Beats[0];
     * var endBeat = api.Score.Tracks[0].Staves[0].Bars[3].Voices[0].Beats[0];
     * api.HighlightPlaybackRange(startBeat, endBeat);
     * api.ApplyPlaybackRangeFromHighlight();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * val startBeat = api.score.tracks[0].staves[0].bars[0].voices[0].beats[0]
     * val endBeat = api.score.tracks[0].staves[0].bars[3].voices[0].beats[0]
     * api.highlightPlaybackRange(startBeat, endBeat)
     * api.applyPlaybackRangeFromHighlight()
     * ```
     */
    public applyPlaybackRangeFromHighlight() {
        const selection = this._selection;
        const tickCache = this._tickCache;
        if (!selection || !tickCache) {
            return;
        }

        if (selection.startBeat === selection.endBeat) {
            if (this.settings.player.resetPlaybackRangeOnClick) {
                this.playbackRange = null;
            } else {
                this.clearPlaybackRangeHighlight();
            }
            if (this.settings.player.enableSeekToClick) {
                this._seekToBeat(selection.startBeat);
            }
            return;
        }

        const beats = this._sortBeats(selection);
        const endBeat = beats.endBeat;
        const endBeatEnd =
            tickCache.getRelativeBeatPlaybackRange(endBeat)?.endTick ??
            endBeat.playbackStart + endBeat.playbackDuration;
        const range = new PlaybackRange();
        range.startTick = this._getBeatStart(tickCache, beats.startBeat);
        range.endTick = tickCache.getMasterBarStart(endBeat.voice.bar.masterBar) + endBeatEnd - 50;
        const restBars = tickCache.multiBarRestInfo?.get(endBeat.voice.bar.index);
        if (restBars) {
            range.endTick = tickCache.getMasterBar(this.score!.masterBars[restBars[restBars.length - 1]]).end - 50;
        }
        this._setPlaybackRange(range, beats);
        this._seekToBeat(beats.startBeat);
    }

    /**
     * Orders the beats by their first playback.
     */
    private _sortBeats(beats: BeatRange): BeatRange {
        const startTick: number =
            this._tickCache?.getBeatStart(beats.startBeat) ?? beats.startBeat.absolutePlaybackStart;
        const endTick: number = this._tickCache?.getBeatStart(beats.endBeat) ?? beats.endBeat.absolutePlaybackStart;
        if (endTick < startTick) {
            return { startBeat: beats.endBeat, endBeat: beats.startBeat };
        }
        return beats;
    }

    /**
     * Cancels the current selection.
     *
     * @remarks
     * The selection is the one started by {@link highlightPlaybackRange} or by the user dragging over beats, before it is
     * applied. The highlight markers show the {@link playbackRange} again, or nothing if there is none. Without a
     * selection nothing happens.
     *
     * To remove the playback range together with its highlight, set {@link playbackRange} to `null`.
     *
     * This method can be used when building custom selection systems (e.g. having draggable handles).
     *
     * @category Methods - Player
     * @since 1.8.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.clearPlaybackRangeHighlight();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.clearPlaybackRangeHighlight();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.clearPlaybackRangeHighlight()
     * ```
     */
    public clearPlaybackRangeHighlight() {
        if (this._selection) {
            this._selection = undefined;
            this._updateRangeHighlight();
        }
    }

    /**
     * This event is fired when the highlight of the playback range or of a selection changes.
     *
     * @remarks
     * This event is fired already during selection and not only when the selection is completed. It is also fired after a
     * render, with the new positions of the highlight. The arguments are empty when the highlight disappears.
     * This event can be used to place additional custom selection markers (like drag handles).
     *
     * @eventProperty
     * @category Events - Player
     * @since 1.8.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.playbackRangeHighlightChanged.on(e => {
     *    updateSelectionHandles(e);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PlaybackRangeHighlightChanged.On(e =>
     * {
     *    UpdateSelectionHandles(e);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.playbackRangeHighlightChanged.on { e ->
     *     updateSelectionHandles(e)
     * }
     * ```
     *
     */
    public readonly playbackRangeHighlightChanged: IEventEmitterOfT<PlaybackHighlightChangeEventArgs> =
        new EventEmitterOfT<PlaybackHighlightChangeEventArgs>();

    /**
     * Finds the beats to highlight in the given layout: a selection whose beats are shown, otherwise the playback range.
     */
    private _findHighlightedBeats(cache: BoundsLookup): BeatRange | undefined {
        const selection = this._selection;
        if (selection && this._areBeatsShown(cache, selection)) {
            return selection.startBeat !== selection.endBeat ? this._sortBeats(selection) : undefined;
        }

        const tickCache = this._tickCache;
        const range = tickCache?.playbackRange;
        if (!range) {
            return undefined;
        }
        let beats = this._playbackRangeBeats;
        if (!beats || !this._areBeatsShown(cache, beats)) {
            const startBeat = tickCache!.findBeat(this._trackIndexLookup!, range.startTick)?.beat;
            const endBeat = tickCache!.findBeat(this._trackIndexLookup!, range.endTick - 1)?.beat;
            if (!startBeat || !endBeat) {
                return undefined;
            }
            beats = this._sortBeats({ startBeat: startBeat!, endBeat: endBeat! });
        }
        return this._areBeatsShown(cache, beats) ? beats : undefined;
    }

    private _areBeatsShown(cache: BoundsLookup, beats: BeatRange): boolean {
        return cache.findBeat(beats.startBeat) !== null && cache.findBeat(beats.endBeat) !== null;
    }

    private _updateRangeHighlight(): void {
        const cache: BoundsLookup | null = this._renderer.boundsLookup;
        const cursors = this.surface.cursors;
        const beats = cache && cursors.isVisible ? this._findHighlightedBeats(cache) : undefined;
        const wasShown = cursors.selectionCount > 0;
        if (wasShown) {
            cursors.clearSelection();
        }
        if (!beats) {
            if (wasShown) {
                (this.playbackRangeHighlightChanged as EventEmitterOfT<PlaybackHighlightChangeEventArgs>).trigger({});
            }
            return;
        }

        const startBeat = beats.startBeat;
        const endBeat = beats.endBeat;
        const startBounds: BeatBounds = cache!.findBeat(startBeat)!;
        const endBounds: BeatBounds = cache!.findBeat(endBeat)!;

        const eventArgs: PlaybackHighlightChangeEventArgs = {
            startBeat,
            startBeatBounds: startBounds,
            endBeat,
            endBeatBounds: endBounds,
            highlightBlocks: []
        };

        let startX: number = startBounds.realBounds.x;
        if (startBeat.index === 0) {
            startX = startBounds.barBounds.masterBarBounds.realBounds.x;
        }

        // the target of a bend in the SongBook mode is a second box of the beat
        const endBoxes = endBounds.barBounds.beats.filter(b => b.beat === endBounds.beat);
        const lastEndBox = endBoxes[endBoxes.length - 1].realBounds;
        let endX: number = lastEndBox.x + lastEndBox.w;
        if (endBeat.index === endBeat.voice.beats.length - 1) {
            endX = endBounds.barBounds.masterBarBounds.realBounds.x + endBounds.barBounds.masterBarBounds.realBounds.w;
        }
        // if the selection goes across multiple staves, we need a special selection highlighting
        if (
            startBounds.barBounds.masterBarBounds.staffSystemBounds !==
            endBounds.barBounds.masterBarBounds.staffSystemBounds
        ) {
            // from the startbeat to the end of the staff,
            // then fill all staffs until the end-beat staff
            // then from staff-start to the end beat (or to end of bar if it's the last beat)
            const staffStartX: number = startBounds.barBounds.masterBarBounds.staffSystemBounds!.visualBounds.x;
            const staffEndX: number =
                startBounds.barBounds.masterBarBounds.staffSystemBounds!.visualBounds.x +
                startBounds.barBounds.masterBarBounds.staffSystemBounds!.visualBounds.w;
            const startSelectionBounds = new Bounds(
                startX,
                startBounds.barBounds.masterBarBounds.visualBounds.y,
                staffEndX - startX,
                startBounds.barBounds.masterBarBounds.visualBounds.h
            );
            cursors.addSelection(startSelectionBounds);
            eventArgs.highlightBlocks!.push(startSelectionBounds);

            const staffStartIndex: number = startBounds.barBounds.masterBarBounds.staffSystemBounds!.index + 1;
            const staffEndIndex: number = endBounds.barBounds.masterBarBounds.staffSystemBounds!.index;
            for (let staffIndex = staffStartIndex; staffIndex < staffEndIndex; staffIndex++) {
                const staffBounds: StaffSystemBounds = cache!.staffSystems[staffIndex];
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
                endBounds.barBounds.masterBarBounds.visualBounds.y,
                endX - staffStartX,
                endBounds.barBounds.masterBarBounds.visualBounds.h
            );
            eventArgs.highlightBlocks!.push(endSelectionBounds);

            cursors.addSelection(endSelectionBounds);
        } else {
            // if the beats are on the same staff, we simply highlight from the startbeat to endbeat
            const selectionBounds = new Bounds(
                startX,
                startBounds.barBounds.masterBarBounds.visualBounds.y,
                endX - startX,
                startBounds.barBounds.masterBarBounds.visualBounds.h
            );

            cursors.addSelection(selectionBounds);
            eventArgs.highlightBlocks!.push(selectionBounds);
        }

        (this.playbackRangeHighlightChanged as EventEmitterOfT<PlaybackHighlightChangeEventArgs>).trigger(eventArgs);
    }

    /**
     * This event is fired whenever a new song is loaded.
     * @remarks
     * This event is fired whenever a new song is loaded or changing due to {@link renderScore} or {@link renderTracks} calls.
     * It is fired after the transposition midi pitches from the settings were applied, but before any midi is generated or rendering is started.
     * This allows any modification of the score before further processing.
     *
     * @eventProperty
     * @category Events - Core
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.scoreLoaded.on((score) => {
     *     updateSongInformationInUi(score);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.ScoreLoaded.On(score =>
     * {
     *     UpdateSongInformationInUi(score);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.scoreLoaded.on { score ->
     *     updateSongInformationInUi(score)
     * }
     * ```
     *
     */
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

    /**
     * This event is fired when alphaTab was resized and is about to rerender the music notation.
     * @remarks
     * This event is fired when alphaTab was resized and is about to rerender the music notation. Before the re-rendering on resize
     * the settings will be updated in the related components. This means that any changes to the layout options or other display settings are
     * considered. This allows to implement scenarios where maybe the scale or the layout mode dynamically changes along the resizing.
     *
     * @eventProperty
     * @category Events - Core
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.resize.on((args) => {
     *     args.settings.scale = args.newWidth > 1300
     *         ? 1.5
     *         : (args.newWidth > 800) ? 1.3 : 1;
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.Resize.On(args =>
     * {
     *     args.Settings.Display.Scale = args.NewWidth > 1300
     *         ? 1.5
     *         : (args.NewWidth > 800) ? 1.3 : 1;
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.resize.on { args ->
     *     args.settings.display.scale = args.newWidth > 1300
     *         ? 1.5
     *         : (args.newWidth > 800) ? 1.3 : 1;
     * });
     * ```
     *
     */
    public readonly resize: IEventEmitterOfT<ResizeEventArgs> = new EventEmitterOfT<ResizeEventArgs>();
    private _onResize(e: ResizeEventArgs): void {
        if (this._isDestroyed) {
            return;
        }
        (this.resize as EventEmitterOfT<ResizeEventArgs>).trigger(e);
        this.platform.triggerEvent('resize', e);
    }

    /**
     * This event is fired when the rendering of the whole music sheet is starting.
     * @remarks
     * All preparations are completed and the layout and render sequence is about to start.
     *
     * @eventProperty
     * @category Events - Core
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.renderStarted.on(() => {
     *     updateProgressBar("Rendering");
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.RenderStarted.On(resized =>
     * {
     *     UpdateProgressBar("Rendering");
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.renderStarted.on { resized ->
     *     updateProgressBar("Rendering");
     * }
     * ```
     *
     */
    public readonly renderStarted: IEventEmitterOfT<boolean> = new EventEmitterOfT<boolean>();
    private _onRenderStarted(resize: boolean): void {
        if (this._isDestroyed) {
            return;
        }
        (this.renderStarted as EventEmitterOfT<boolean>).trigger(resize);
        this.platform.triggerEvent('renderStarted', resize);
    }

    /**
     * This event is fired when the rendering of the whole music sheet is finished.
     * @remarks
     * This event is fired when the rendering of the whole music sheet is finished from the render engine side. There might be still tasks open for
     * the display component to visually display the rendered components when this event is notified (e.g. resizing of DOM elements are done).
     *
     * @eventProperty
     * @category Events - Core
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.renderFinished.on(() => {
     *     updateProgressBar("Finishing");
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.RenderFinished.On(() =>
     * {
     *     UpdateProgressBar("Finishing");
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.renderFinished.on {
     *     updateProgressBar("Finishing")
     * }
     * ```
     *
     */
    public readonly renderFinished: IEventEmitterOfT<RenderFinishedEventArgs> =
        new EventEmitterOfT<RenderFinishedEventArgs>();
    private _onRenderFinished(renderingResult: RenderFinishedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }
        (this.renderFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(renderingResult);
        this.platform.triggerEvent('renderFinished', renderingResult);
    }

    /**
     * This event is fired when the rendering of the whole music sheet is finished, and all handlers of `renderFinished` ran.
     * @remarks
     * If {@link CoreSettings.enableLazyLoading} is enabled not all partial images of the music sheet might be rendered.
     * In this case the `renderFinished` event rather represents that the whole music sheet has been layouted and arranged
     * and every partial image can be requested for rendering. If you neeed more fine-grained access
     * to the actual layouting and rendering progress, you need to look at the low-level apis {@link IScoreRenderer.partialLayoutFinished} and
     * {@link IScoreRenderer.partialRenderFinished} accessible via {@link renderer}.
     *
     * @eventProperty
     * @category Events - Core
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.postRenderFinished.on(() => {
     *     hideLoadingIndicator();
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PostRenderFinished.On(() =>
     * {
     *     HideLoadingIndicator();
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.postRenderFinished.on {
     *     hideLoadingIndicator();
     * }
     * ```
     *
     */
    public readonly postRenderFinished: IEventEmitter = new EventEmitter();
    private _onPostRenderFinished(): void {
        if (this._isDestroyed) {
            return;
        }

        this._beatVisibilityChecker.bounds = this.boundsLookup;

        this._currentBeat = null;
        this._cursorUpdateTick(this._previousTick, false, 1, false, true);
        this._updateRangeHighlight();

        (this.postRenderFinished as EventEmitter).trigger();
        this.platform.triggerEvent('postRenderFinished', null);
    }

    /**
     * This event is fired when an error within alphatab occurred.
     *
     * @remarks
     * This event is fired when an error within alphatab occurred. Use this event as global error handler to show errors
     * to end-users. Due to the asynchronous nature of alphaTab, no call to the API will directly throw an error if it fails.
     * Instead a signal to this error handlers will be sent.
     *
     * @eventProperty
     * @category Events - Core
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.error.on((error) {
     *     displayError(error);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.Error.On((error) =>
     * {
     *     DisplayError(error);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.error.on { error ->
     *     displayError(error)
     * }
     * ```
     *
     */
    public readonly error: IEventEmitterOfT<Error> = new EventEmitterOfT<Error>();
    /**
     * @internal
     */
    public onError(error: Error): void {
        if (this._isDestroyed) {
            return;
        }
        Logger.error('API', 'An unexpected error occurred', error);
        (this.error as EventEmitterOfT<Error>).trigger(error);
        this.platform.triggerEvent('error', error);
    }

    /**
     * This event is fired when all required data for playback is loaded and ready.
     * @remarks
     * This event is fired when all required data for playback is loaded and ready. The player is ready for playback when
     * all background workers are started, the audio output is initialized, a soundfont is loaded, and a song was loaded into the player as midi file.
     *
     * {@link play} works before this event: without a soundfont the playback is silent, and the sound joins when the soundfont
     * is loaded. If playback is already running then, it keeps running and this event fires with the sound joining.
     *
     * @eventProperty
     * @category Events - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.playerReady.on(() => {
     *     enablePlayerControls();
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PlayerReady.On(() =>
     * {
     *     EnablePlayerControls()
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.playerReady.on {
     *     enablePlayerControls()
     * }
     * ```
     */
    public get playerReady(): IEventEmitter {
        return this._player.readyForPlayback;
    }

    private _onPlayerReady(): void {
        if (this._isDestroyed) {
            return;
        }
        this.platform.triggerEvent('playerReady', null);
    }

    /**
     * This event is fired when the playback of the whole song finished.
     * @remarks
     * This event is finished regardless on whether looping is enabled or not.
     *
     * @eventProperty
     * @category Events - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.playerFinished.on((args) => {
     *     // speed trainer
     *     api.playbackSpeed = Math.min(1.0, api.playbackSpeed + 0.1);
     * });
     * api.isLooping = true;
     * api.playbackSpeed = 0.5;
     * api.play()
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PlayerFinished.On(() =>
     * {
     *     // speed trainer
     *     api.PlaybackSpeed = Math.Min(1.0, api.PlaybackSpeed + 0.1);
     * });
     * api.IsLooping = true;
     * api.PlaybackSpeed = 0.5;
     * api.Play();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.playerFinished.on {
     *     // speed trainer
     *     api.playbackSpeed = min(1.0, api.playbackSpeed + 0.1);
     * }
     * api.isLooping = true
     * api.playbackSpeed = 0.5
     * api.play()
     * ```
     *
     */
    public get playerFinished(): IEventEmitter {
        return this._player.finished;
    }
    private _onPlayerFinished(): void {
        if (this._isDestroyed) {
            return;
        }
        this.platform.triggerEvent('playerFinished', null);
    }

    /**
     * This event is fired when the SoundFont needed for playback was loaded.
     *
     * @eventProperty
     * @category Events - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.soundFontLoaded.on(() => {
     *     hideSoundFontLoadingIndicator();
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.SoundFontLoaded.On(() =>
     * {
     *     HideSoundFontLoadingIndicator();
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...);
     * api.soundFontLoaded.on {
     *     hideSoundFontLoadingIndicator();
     * }
     * ```
     *
     */
    public get soundFontLoaded(): IEventEmitter {
        return this._player.soundFontLoaded;
    }
    private _onSoundFontLoaded(): void {
        if (this._isDestroyed) {
            return;
        }
        this.platform.triggerEvent('soundFontLoaded', null);
    }

    /**
     * This event is fired when loading a SoundFont failed.
     * @remarks
     * The error is a failed download, data which is no SoundFont, or a SoundFont the platform cannot decode. It is also
     * reported through {@link error}, which fires first with the same object.
     *
     * After a failed download the SoundFonts loaded before stay in use. Data which cannot be read removes them, unless
     * it was loaded with `append`.
     *
     * A handler can load another SoundFont. If that one fails too, the event fires again: stop after a number of tries.
     * The event is not repeated for handlers registered after the failure.
     *
     * @eventProperty
     * @category Events - Player
     * @since 1.10.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.soundFontLoadFailed.on((error) => {
     *     showSoundFontError(error);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.SoundFontLoadFailed.On(error =>
     * {
     *     ShowSoundFontError(error);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...);
     * api.soundFontLoadFailed.on { error ->
     *     showSoundFontError(error)
     * }
     * ```
     *
     */
    public get soundFontLoadFailed(): IEventEmitterOfT<Error> {
        return this._player.soundFontLoadFailed;
    }
    private _onSoundFontLoadFailed(error: Error): void {
        this.onError(error);
        if (this._isDestroyed) {
            return;
        }
        this.platform.triggerEvent('soundFontLoadFailed', error);
    }

    /**
     * This event is fired when a Midi file is being loaded.
     *
     * @remarks
     * This event is fired when a Midi file for the song was generated and is being loaded
     * by the synthesizer. This event can be used to inspect or modify the midi events
     * which will be played for the song. This can be used to generate other visual representations
     * of the song.
     *
     * > [!NOTE]
     * > The generated midi file will NOT contain any metronome and count-in related events. The metronome and
     * > count-in ticks are handled within the synthesizer.
     *
     * @eventProperty
     * @category Events - Player
     * @since 1.2.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.midiLoad.on(file => {
     *     initializePianoPractice(file);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.MidiLoad.On(file =>
     * {
     *     InitializePianoPractice(file);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.midiLoad.on { file ->
     *     initializePianoPractice(file)
     * }
     * ```
     *
     */
    public readonly midiLoad: IEventEmitterOfT<MidiFile> = new EventEmitterOfT<MidiFile>();
    private _onMidiLoad(e: MidiFile): void {
        if (this._isDestroyed) {
            return;
        }
        (this.midiLoad as EventEmitterOfT<MidiFile>).trigger(e);
        this.platform.triggerEvent('midiLoad', e);
    }

    /**
     * This event is fired when the Midi file needed for playback was loaded.
     *
     * @eventProperty
     * @category Events - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.midiLoaded.on(e => {
     *     hideGeneratingAudioIndicator();
     *     updateSongDuration(e.endTime);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.MidiLoaded.On(e =>
     * {
     *     HideGeneratingAudioIndicator();
     *     UpdateSongDuration(e.EndTime);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.midiLoaded.on { e ->
     *     hideGeneratingAudioIndicator()
     *     updateSongDuration(e.endTime)
     * }
     * ```
     *
     */
    public readonly midiLoaded: IEventEmitterOfT<PositionChangedEventArgs>;
    private _onMidiLoaded(e: PositionChangedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }
        (this.midiLoaded as EventEmitterOfT<PositionChangedEventArgs>).trigger(e);
        this.platform.triggerEvent('midiFileLoaded', e);
    }

    /**
     * This event is fired when the playback state changed.
     *
     * @remarks
     * It fires before the call of {@link play}, {@link pause}, {@link playPause} or {@link stop} which changes the state
     * returns. Calls of these methods inside a handler run after the handler.
     *
     * With a count-in it fires twice with `PlayerState.Playing`: when the count-in starts and when the song starts.
     *
     * @eventProperty
     * @category Events - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.playerStateChanged.on((args) => {
     *     updatePlayerControls(args.state, args.stopped);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PlayerStateChanged.On(args =>
     * {
     *     UpdatePlayerControls(args);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.playerStateChanged.on { args ->
     *     updatePlayerControls(args)
     * }
     * ```
     *
     */
    public get playerStateChanged(): IEventEmitterOfT<PlayerStateChangedEventArgs> {
        return this._player.stateChanged;
    }

    private _onPlayerStateChanged(e: PlayerStateChangedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }

        if (!e.stopped && e.state === PlayerState.Paused) {
            const cursorBeat = this._currentBeat;
            const tickCache = this._tickCache;
            if (cursorBeat && tickCache) {
                // the cursor may be behind the position, and the position in bars which are not displayed
                const tick = this._player.tickPosition;
                const beat = tickCache.findBeatWithChecker(this._beatVisibilityChecker, tick, cursorBeat);
                if (beat && tick >= beat.start && tick < beat.end) {
                    this._player.tickPosition = beat.start;
                }
                this.scrollToCursor();
            }
        }

        this.platform.triggerEvent('playerStateChanged', e);
    }

    /**
     * This event is fired when the current playback position of the song changed.
     *
     * @remarks
     * It fires several times per second during playback, and for every seek before the call which seeks returns
     * ({@link PositionChangedEventArgs.isSeek} is `true` then).
     *
     * @eventProperty
     * @category Events - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.playerPositionChanged.on((args) => {
     *     updatePlayerPosition(args);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PlayerPositionChanged.On(args =>
     * {
     *     UpdatePlayerPosition(args);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.playerPositionChanged.on { args ->
     *     updatePlayerPosition(args)
     * }
     * ```
     *
     */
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

    /**
     * This event is fired when the synthesizer played certain midi events.
     *
     * @remarks
     * This event is fired when the synthesizer played certain midi events. This allows reacing on various low level
     * audio playback elements like notes/rests played or metronome ticks.
     *
     * It fires in every player mode when the user hears the events, also when only a backing track or external media is
     * heard. Only the types in {@link midiEventsPlayedFilter} are reported.
     *
     * Refer to the [related guide](https://www.alphatab.net/docs/guides/handling-midi-events) to learn more about this feature.
     *
     * Also note that the provided data models changed significantly in {@version 1.3.0}. We try to provide backwards compatibility
     * until some extend but highly encourage changing to the new models in case of problems.
     *
     * @eventProperty
     * @category Events - Player
     * @since 1.2.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.midiEventsPlayedFilter = [alphaTab.midi.MidiEventType.AlphaTabMetronome];
     * api.midiEventsPlayed.on(function(e) {
     *   for(const midi of e.events) {
     *     if(midi.isMetronome) {
     *       console.log('Metronome tick ' + midi.tick);
     *     }
     *   }
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.MidiEventsPlayedFilter = new MidiEventType[] { AlphaTab.Midi.MidiEventType.AlphaTabMetronome };
     * api.MidiEventsPlayed.On(e =>
     * {
     *   foreach(var midi of e.events)
     *   {
     *     if(midi is AlphaTab.Midi.AlphaTabMetronomeEvent sysex && sysex.IsMetronome)
     *     {
     *       Console.WriteLine("Metronome tick " + midi.Tick);
     *     }
     *   }
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...);
     * api.midiEventsPlayedFilter = alphaTab.collections.List<alphaTab.midi.MidiEventType>( alphaTab.midi.MidiEventType.AlphaTabMetronome )
     * api.midiEventsPlayed.on { e ->
     *   for (midi in e.events) {
     *     if(midi instanceof alphaTab.midi.AlphaTabMetronomeEvent && midi.isMetronome) {
     *       println("Metronome tick " + midi.tick);
     *     }
     *   }
     * }
     * ```
     * @see {@link MidiEvent}
     * @see {@link TimeSignatureEvent}
     * @see {@link AlphaTabMetronomeEvent}
     * @see {@link AlphaTabRestEvent}
     * @see {@link NoteOnEvent}
     * @see {@link NoteOffEvent}
     * @see {@link ControlChangeEvent}
     * @see {@link ProgramChangeEvent}
     * @see {@link TempoChangeEvent}
     * @see {@link PitchBendEvent}
     * @see {@link NoteBendEvent}
     * @see {@link EndOfTrackEvent}
     * @see {@link MetaEvent}
     * @see {@link MetaDataEvent}
     * @see {@link MetaNumberEvent}
     * @see {@link Midi20PerNotePitchBendEvent}
     * @see {@link SystemCommonEvent}
     * @see {@link SystemExclusiveEvent}
     */
    public get midiEventsPlayed(): IEventEmitterOfT<MidiEventsPlayedEventArgs> {
        return this._player.midiEventsPlayed;
    }

    private _onMidiEventsPlayed(e: MidiEventsPlayedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }
        this.platform.triggerEvent('midiEventsPlayed', e);
    }

    /**
     * This event is fired when the playback range changed.
     *
     * @eventProperty
     * @category Events - Player
     * @since 1.2.3
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.playbackRangeChanged.on((args) => {
     *     if (args.playbackRange) {
     *         highlightRangeInProgressBar(args.playbackRange.startTick, args.playbackRange.endTick);
     *     } else {
     *         clearHighlightInProgressBar();
     *     }
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.PlaybackRangeChanged.On(args =>
     * {
     *     if (args.PlaybackRange != null)
     *     {
     *         HighlightRangeInProgressBar(args.PlaybackRange.StartTick, args.PlaybackRange.EndTick);
     *     }
     *     else
     *     {
     *         ClearHighlightInProgressBar();
     *     }
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.playbackRangeChanged.on { args ->
     *     val playbackRange = args.playbackRange
     *     if (playbackRange != null) {
     *         highlightRangeInProgressBar(playbackRange.startTick, playbackRange.endTick)
     *     } else {
     *         clearHighlightInProgressBar()
     *     }
     * }
     * ```
     *
     */
    public get playbackRangeChanged(): IEventEmitterOfT<PlaybackRangeChangedEventArgs> {
        return this._player.playbackRangeChanged;
    }
    private _onPlaybackRangeChanged(e: PlaybackRangeChangedEventArgs): void {
        if (this._isDestroyed) {
            return;
        }
        this.platform.triggerEvent('playbackRangeChanged', e);
    }

    /**
     * This event is fired when a settings update was requested.
     *
     * @eventProperty
     * @category Events - Core
     * @since 1.6.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.settingsUpdated.on(() => {
     *     updateSettingsUI(api.settings);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * api.SettingsUpdated.On(() =>
     * {
     *     UpdateSettingsUI(api.settings);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val api = AlphaTabApi<MyControl>(...)
     * api.SettingsUpdated.on {
     *     updateSettingsUI(api.settings)
     * }
     * ```
     *
     */
    public readonly settingsUpdated: IEventEmitter = new EventEmitter();
    private _onSettingsUpdated(): void {
        if (this._isDestroyed) {
            return;
        }
        (this.settingsUpdated as EventEmitter).trigger();
        this.platform.triggerEvent('settingsUpdated', null);
    }

    /**
     * Loads and lists the available output devices which can be used by the player.
     * @returns the list of available devices or an empty list if there are no permissions, or the player is not enabled.
     *
     * @remarks
     * Will request permissions if needed.
     *
     * The values provided, can be passed into {@link setOutputDevice} to change dynamically the output device on which
     * the sound is played.
     *
     * In the web version this functionality relies on experimental APIs and might not yet be available in all browsers. https://caniuse.com/mdn-api_audiocontext_sinkid
     *
     * Delegates to {@link player} ({@link IAlphaSynth.enumerateOutputDevices}).
     * @category Methods - Player
     * @since 1.5.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * const devices = await api.enumerateOutputDevices();
     *
     * buildDeviceSelector(devices, async selectedDevice => {
     *   await api.setOutputDevice(selectedDevice);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * var devices = await api.EnumerateOutputDevices();
     *
     * BuildDeviceSelector(devices, async selectedDevice => {
     *   await api.SetOutputDevice(selectedDevice);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * fun init() = kotlinx.coroutines.runBlocking {
     *   val api = AlphaTabApi<MyControl>(...)
     *   val devices = api.enumerateOutputDevices().await()
     *
     *   buildDeviceSelector(devices, fun (selectedDevice) {
     *     suspend {
     *       await api.setOutputDevice(selectedDevice)
     *     }
     *   });
     * }
     * ```
     */
    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        return await this._player.enumerateOutputDevices();
    }

    /**
     * Changes the output device which should be used for playing the audio (player must be enabled).
     * @param device The output device to use, or null to switch to the default device.
     *
     * @remarks
     * Use {@link enumerateOutputDevices} to load the list of available devices.
     *
     * With {@link PlayerMode.EnabledBackingTrackWithSynthesizer} and {@link PlayerMode.EnabledExternalMediaWithSynthesizer}
     * the device applies to the media and to the synthesizer playing with it.
     *
     * In the web version this functionality relies on experimental APIs and might not yet be available in all browsers. https://caniuse.com/mdn-api_audiocontext_sinkid
     *
     * Delegates to {@link player} ({@link IAlphaSynth.setOutputDevice}).
     * @category Methods - Player
     * @since 1.5.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * const devices = await api.enumerateOutputDevices();
     *
     * buildDeviceSelector(devices, async selectedDevice => {
     *   await api.setOutputDevice(selectedDevice);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * var devices = await api.EnumerateOutputDevices();
     *
     * BuildDeviceSelector(devices, async selectedDevice => {
     *   await api.SetOutputDevice(selectedDevice);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * fun init() = kotlinx.coroutines.runBlocking {
     *   val api = AlphaTabApi<MyControl>(...)
     *   val devices = api.enumerateOutputDevices().await()
     *
     *   buildDeviceSelector(devices, fun (selectedDevice) {
     *     suspend {
     *       await api.setOutputDevice(selectedDevice)
     *     }
     *   });
     * }
     * ```
     */
    public async setOutputDevice(device: ISynthOutputDevice | null): Promise<void> {
        await this._player.setOutputDevice(device);
    }

    /**
     * The currently configured output device if changed via {@link setOutputDevice}.
     * @returns The custom configured output device which was set via {@link setOutputDevice} or `null`
     * if the default outputDevice is used.
     * The output device might change dynamically if devices are connected/disconnected (e.g. bluetooth headset).
     *
     * @remarks
     * Assumes {@link setOutputDevice} has been used.
     * In the web version this functionality relies on experimental APIs and might not yet be available in all browsers. https://caniuse.com/mdn-api_audiocontext_sinkid
     *
     * Delegates to {@link player} ({@link IAlphaSynth.getOutputDevice}).
     *
     * @category Methods - Player
     * @since 1.5.0
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * updateOutputDeviceUI(await api.getOutputDevice())
     * ```
     *
     * @example
     * C#
     * ```cs
     * var api = new AlphaTabApi<MyControl>(...);
     * UpdateOutputDeviceUI(await api.GetOutputDevice())
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * fun init() = kotlinx.coroutines.runBlocking {
     *   val api = AlphaTabApi<MyControl>(...)
     *   updateOutputDeviceUI(api.getOutputDevice().await())
     * }
     * ```
     *
     */
    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        return await this._player.getOutputDevice();
    }

    /**
     * Starts the audio export for the currently loaded song.
     * @remarks
     * This will not export or use any backing track media but will always use the synthesizer to generate the output.
     * This method works with any PlayerMode active but changing the mode during export can lead to unexpected side effects.
     *
     * See [Audio Export](https://www.alphatab.net/docs/guides/audio-export) for further guidance how to use this feature.
     *
     * The exporter comes from {@link player} ({@link IAlphaSynth.createAudioExporter}), without a player from the
     * UI facade; the song is generated from the current score.
     *
     * @param options The export options.
     * @category Methods - Player
     * @since 1.6.0
     * @returns An exporter instance to export the audio in a streaming fashion.
     */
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

        for (const [trackIndex, program] of options.trackProgram) {
            if (trackIndex < this.score.tracks.length) {
                const track = this.score.tracks[trackIndex];
                optionsWithChannels.trackProgram.set(track.playbackInfo.primaryChannel, program);
                optionsWithChannels.trackProgram.set(track.playbackInfo.secondaryChannel, program);
            }
        }

        for (const [trackIndex, balance] of options.trackBalance) {
            if (trackIndex < this.score.tracks.length) {
                const track = this.score.tracks[trackIndex];
                optionsWithChannels.trackBalance.set(track.playbackInfo.primaryChannel, balance);
                optionsWithChannels.trackBalance.set(track.playbackInfo.secondaryChannel, balance);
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
