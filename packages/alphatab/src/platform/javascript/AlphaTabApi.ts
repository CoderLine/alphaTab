import { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { MidiFile, MidiFileFormat } from '@coderline/alphatab/midi/MidiFile';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { IEventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import type { Track } from '@coderline/alphatab/model/Track';
import { BrowserPlatformFacade } from '@coderline/alphatab/platform/javascript/BrowserPlatformFacade';
import { BrowserUiFacade } from '@coderline/alphatab/platform/javascript/BrowserUiFacade';
import { Html5Canvas } from '@coderline/alphatab/platform/javascript/Html5Canvas';
import type { IBrowserUiFacade } from '@coderline/alphatab/platform/javascript/IBrowserUiFacade';
import type { ProgressEventArgs } from '@coderline/alphatab/ProgressEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import type { ScoreRendererWrapper } from '@coderline/alphatab/rendering/ScoreRendererWrapper';
import type { Settings } from '@coderline/alphatab/Settings';
import { AudioExportOptions, type IAudioExporter } from '@coderline/alphatab/synth/IAudioExporter';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { SettingsSerializer } from '@coderline/alphatab/generated/SettingsSerializer';
import type { SettingsJson } from '@coderline/alphatab/generated/SettingsJson';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';

/**
 * @target web
 * @public
 */
export class AlphaTabApi extends AlphaTabApiBase<SettingsJson | Settings> {
    /**
     * @inheritdoc
     */
    declare public readonly uiFacade: IBrowserUiFacade;

    /**
     * Initializes a new instance of the {@link AlphaTabApi} class.
     * @param element The HTML element into which alphaTab should be initialized.
     * @param settings The settings to use.
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'), { display: { scale: 1.2 }});
     * ```
     */
    public constructor(element: HTMLElement, options: SettingsJson | Settings) {
        super(new BrowserUiFacade(element), options);
        this.soundFontLoad = (this.platform as BrowserPlatformFacade).soundFontLoad;
        // the canvas is recreated when the render engine changes
        this.renderer.preRender.on(() => {
            const renderer = (this.renderer as ScoreRendererWrapper).instance;
            if (renderer instanceof ScoreRenderer && renderer.canvas instanceof Html5Canvas) {
                renderer.canvas.container = element;
            }
        });
    }

    /**
     * @inheritdoc
     */
    public override tex(tex: string, tracks?: number[] | 'all'): void {
        super.tex(tex, BrowserPlatformFacade.parseTracks(tracks));
    }

    /**
     * @inheritdoc
     */
    public override updateSettings(change?: ((settings: Settings) => void) | SettingsJson | Settings): void {
        if (typeof change === 'object') {
            const resources = this.settings.display.resources;
            const musicFont = resources.smuflFontFamilyName;
            SettingsSerializer.fromJson(this.settings, change);
            // names the music font loaded for this API object, which other settings objects do not know
            resources.smuflFontFamilyName = musicFont;
            change = undefined;
        }
        super.updateSettings(change);
    }

    /**
     * Opens a popup window with the rendered music notation for printing.
     * @param width An optional custom width as CSS width that should be used. Best is to use a CSS width that is suitable for your preferred page size.
     * @param additionalSettings An optional parameter to specify additional setting values which should be respected during printing ({@since 1.2.0})
     * @remarks
     * Opens a popup window with the rendered music notation for printing. The default display of alphaTab in the browser is not very
     * suitable for printing. The items are lazy loaded, the width can be dynamic, and the scale might be better suitable for screens.
     * This function opens a popup window which is filled with a by-default A4 optimized view of the rendered score:
     *
     * * Lazy loading is disabled
     * * The scale is reduced to 0.8
     * * The stretch force is reduced to 0.8
     * * The width is optimized to A4. Portrait if the page-layout is used, landscape if the horizontal-layout is used.
     *
     * Browsers open the window only in response to a user action like a click. If it is blocked, the {@link error} event
     * is raised. To print the page itself instead, follow the
     * [related guide](https://www.alphatab.net/docs/features/interact/lazy-loading#print-pdf-and-screenshots).
     *
     * @category Methods - Core
     * @since 0.9.4
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.print();
     * api.print(undefined, { display: { barsPerRow: 5 } });
     * ```
     */
    public print(width?: string, additionalSettings: unknown = null): void {
        // prepare a popup window for printing (a4 width, window height, centered)
        const preview = window.open('', '', 'width=0,height=0');
        if (!preview) {
            this.onError(
                new AlphaTabError(
                    AlphaTabErrorType.General,
                    'The print window was blocked. Call print() from a click handler and allow popups for this page.'
                )
            );
            return;
        }
        const a4: HTMLElement = preview.document.createElement('div');
        if (width) {
            a4.style.width = width;
        } else {
            if (this.settings.display.layoutMode === LayoutMode.Horizontal) {
                a4.style.width = '297mm';
            } else {
                a4.style.width = '210mm';
            }
        }
        // the style is a workaround for browser having problems with printing using absolute positions.
        preview.document.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <style>
            .at-surface {
                width: auto !important;
                height: auto !important;
            }
            .at-surface > div {
                position: relative!important;
                left: auto !important;
                top: auto !important;
                break-inside: avoid;
            }
            </style>
          </head>
          <body></body>
        </html>
        `);
        // Firefox keeps `document.fonts.ready` of an open document pending
        preview.document.close();
        const score = this.score;
        if (score) {
            if (score.artist && score.title) {
                preview.document.title = `${score.title} - ${score.artist}`;
            } else if (score.title) {
                preview.document.title = `${score.title}`;
            }
        }
        preview.document.body.appendChild(a4);
        const dualScreenLeft: number =
            typeof (window as any).screenLeft !== 'undefined' ? (window as any).screenLeft : (window as any).left;
        const dualScreenTop: number =
            typeof (window as any).screenTop !== 'undefined' ? (window as any).screenTop : (window as any).top;
        const screenWidth: number =
            'innerWidth' in window
                ? window.innerWidth
                : 'clientWidth' in document.documentElement
                  ? document.documentElement.clientWidth
                  : (window as Window).screen.width;
        const screenHeight: number =
            'innerHeight' in window
                ? window.innerHeight
                : 'clientHeight' in document.documentElement
                  ? document.documentElement.clientHeight
                  : (window as Window).screen.height;
        const w: number = a4.offsetWidth + 50;
        const h: number = window.innerHeight;
        const left: number = ((screenWidth / 2) | 0) - ((w / 2) | 0) + dualScreenLeft;
        const top: number = ((screenHeight / 2) | 0) - ((h / 2) | 0) + dualScreenTop;
        preview.resizeTo(w, h);
        preview.moveTo(left, top);
        preview.focus();
        // render alphaTab
        const settings: Settings = JsonConverter.jsObjectToSettings(JsonConverter.settingsToJsObject(this.settings));
        settings.core.enableLazyLoading = false;
        settings.core.useWorkers = true;
        settings.core.file = null;
        settings.core.tracks = null;
        settings.player.enableCursor = false;
        settings.player.playerMode = PlayerMode.Disabled;
        settings.player.enableElementHighlighting = false;
        settings.player.enableSeekToClick = false;
        settings.player.enablePlaybackRangeSelection = false;
        settings.player.soundFont = null;
        settings.display.scale = 0.8;
        settings.display.stretchForce = 0.8;
        SettingsSerializer.fromJson(settings, additionalSettings);
        const alphaTab: AlphaTabApi = new AlphaTabApi(a4, settings);
        preview.onunload = () => {
            alphaTab.destroy();
        };
        alphaTab.renderer.postRenderFinished.on(() => {
            preview.print();
        });
        alphaTab.renderTracks(this.tracks);
    }

    /**
     * Generates an SMF1.0 file and downloads it
     * @remarks
     * Generates a SMF1.0 compliant MIDI file of the currently loaded song and starts the download of it.
     * Please be aware that SMF1.0 does not support bends per note which might result in wrong bend effects
     * in case multiple bends are applied on the same beat (e.g. two notes bending or vibrato + bends).
     *
     * @param format The format of the file. By default every track of the song is a MIDI track with its name;
     * {@link MidiFileFormat.SingleTrackMultiChannel} writes one track with all events. The default before 1.10 was
     * a single track.
     *
     * @category Methods - Core
     * @since 1.3.0
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.downloadMidi();
     * ```
     */
    public downloadMidi(format: MidiFileFormat = MidiFileFormat.MultiTrack): void {
        if (!this.score) {
            return;
        }

        const midiFile: MidiFile = new MidiFile();
        midiFile.format = format;
        const handler: AlphaSynthMidiFileHandler = new AlphaSynthMidiFileHandler(midiFile);
        const generator: MidiFileGenerator = new MidiFileGenerator(this.score, this.settings, handler);
        generator.generate();
        const binary: Uint8Array = midiFile.toBinary();
        const fileName: string = !this.score.title ? 'File.mid' : `${this.score.title}.mid`;
        const dlLink: HTMLAnchorElement = document.createElement('a');
        dlLink.download = fileName;
        const blob: Blob = new Blob([binary as Uint8Array<ArrayBuffer>], {
            type: 'audio/midi'
        });
        const url: string = URL.createObjectURL(blob);
        dlLink.href = url;
        dlLink.style.display = 'none';
        document.body.appendChild(dlLink);
        dlLink.click();
        document.body.removeChild(dlLink);
    }

    /**
     * @inheritdoc
     */
    public override changeTrackMute(tracks: Track[], mute: boolean): void {
        const trackList: Track[] = this._trackIndexesToTracks(BrowserPlatformFacade.parseTracks(tracks));
        super.changeTrackMute(trackList, mute);
    }

    /**
     * @inheritdoc
     */
    public override changeTrackSolo(tracks: Track[], solo: boolean): void {
        const trackList: Track[] = this._trackIndexesToTracks(BrowserPlatformFacade.parseTracks(tracks));
        super.changeTrackSolo(trackList, solo);
    }

    /**
     * @inheritdoc
     */
    public override changeTrackVolume(tracks: Track[], volume: number): void {
        const trackList: Track[] = this._trackIndexesToTracks(BrowserPlatformFacade.parseTracks(tracks));
        super.changeTrackVolume(trackList, volume);
    }

    /**
     * @inheritdoc
     */
    public override async exportAudio(options: Partial<AudioExportOptions>): Promise<IAudioExporter> {
        return await super.exportAudio(Object.assign(new AudioExportOptions(), options));
    }

    private _trackIndexesToTracks(trackIndexes: number[]): Track[] {
        if (!this.score) {
            return [];
        }
        const tracks: Track[] = [];
        if (trackIndexes.length === 1 && trackIndexes[0] === -1) {
            for (const track of this.score.tracks) {
                tracks.push(track);
            }
        } else {
            for (const index of trackIndexes) {
                if (index >= 0 && index < this.score.tracks.length) {
                    tracks.push(this.score.tracks[index]);
                }
            }
        }
        return tracks;
    }

    /**
     * This event is fired when the SoundFont is being loaded.
     * @remarks
     * This event is fired when the SoundFont is being loaded and reports the progress accordingly.
     *
     * @eventProperty
     * @category Events - Player
     * @since 0.9.4
     *
     * @example
     * JavaScript
     * ```js
     * const api = new alphaTab.AlphaTabApi(document.querySelector('#alphaTab'));
     * api.soundFontLoad.on((e) => {
     *     updateProgress(e.loaded, e.total);
     * });
     * ```
     */
    public readonly soundFontLoad: IEventEmitterOfT<ProgressEventArgs>;

    /**
     * Triggers a load of the soundfont from the given URL.
     * @param url The URL from which to load the soundfont
     * @param append Whether to fully replace or append the data from the given soundfont.
     * @remarks
     * Loading the deprecated `sonivox.sf2` or `sonivox.sf3` logs a warning once per URL; use `default.sf3`
     * from the same folder of the package instead.
     * @category Methods - Player
     * @since 0.9.4
     */
    public loadSoundFontFromUrl(url: string, append: boolean): void {
        (this.platform as BrowserPlatformFacade).loadSoundFontFromUrl(url, append);
    }
}
