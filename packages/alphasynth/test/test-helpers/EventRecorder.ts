import type { BankInfoEventArgs } from '@coderline/alphasynth/player/events/BankInfoEventArgs';
import type { LoadFailedEventArgs } from '@coderline/alphasynth/player/events/LoadFailedEventArgs';
import type { PlaybackRangeChangedEventArgs } from '@coderline/alphasynth/player/events/PlaybackRangeChangedEventArgs';
import type { PlayerStateChangedEventArgs } from '@coderline/alphasynth/player/events/PlayerStateChangedEventArgs';
import type { PlaybackPosition, SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';

/**
 * Subscribes to every public event on a {@link SynthPlayer} and records
 * each delivery. Tests inspect the typed arrays directly.
 *
 * Note: emitters with `fireOnRegister` (e.g. `stateChanged`) deliver one
 * event the moment the recorder attaches, reflecting the cached current
 * state. Tests that care only about post-attach transitions can either
 * inspect entries beyond index 0 or call {@link clear} immediately after
 * construction.
 * @internal
 */
export class EventRecorder {
    public readyCalls: number = 0;
    public bankLoadedCalls: number = 0;
    public bankInfoEvents: Array<BankInfoEventArgs> = [];
    public midiLoadedCalls: number = 0;
    public soundFontCountChanges: Array<number> = [];
    public soundFontLoadFailedEvents: Array<LoadFailedEventArgs> = [];
    public midiLoadFailedEvents: Array<LoadFailedEventArgs> = [];
    public positionChanges: Array<PlaybackPosition> = [];
    public stateChanges: Array<PlayerStateChangedEventArgs> = [];
    public playbackEndedCalls: number = 0;
    public countInFinishedCalls: number = 0;
    public oneTimeFinishedCalls: number = 0;
    public playbackRangeChanges: Array<PlaybackRangeChangedEventArgs> = [];

    private readonly _disposers: Array<() => void> = [];

    public constructor(player: SynthPlayer) {
        this._disposers.push(
            player.ready.on(() => {
                this.readyCalls++;
            })
        );
        this._disposers.push(
            player.bankLoaded.on(() => {
                this.bankLoadedCalls++;
            })
        );
        this._disposers.push(
            player.bankInfo.on((arg: BankInfoEventArgs) => {
                this.bankInfoEvents.push(arg);
            })
        );
        this._disposers.push(
            player.midiLoaded.on((_info: PlaybackPosition) => {
                this.midiLoadedCalls++;
            })
        );
        this._disposers.push(
            player.soundFontCountChanged.on((arg: number) => {
                this.soundFontCountChanges.push(arg);
            })
        );
        this._disposers.push(
            player.soundFontLoadFailed.on((arg: LoadFailedEventArgs) => {
                this.soundFontLoadFailedEvents.push(arg);
            })
        );
        this._disposers.push(
            player.midiLoadFailed.on((arg: LoadFailedEventArgs) => {
                this.midiLoadFailedEvents.push(arg);
            })
        );
        this._disposers.push(
            player.positionChanged.on((arg: PlaybackPosition) => {
                this.positionChanges.push(arg);
            })
        );
        this._disposers.push(
            player.stateChanged.on((arg: PlayerStateChangedEventArgs) => {
                this.stateChanges.push(arg);
            })
        );
        this._disposers.push(
            player.playbackEnded.on(() => {
                this.playbackEndedCalls++;
            })
        );
        this._disposers.push(
            player.countInFinished.on(() => {
                this.countInFinishedCalls++;
            })
        );
        this._disposers.push(
            player.oneTimeFinished.on(() => {
                this.oneTimeFinishedCalls++;
            })
        );
        this._disposers.push(
            player.playbackRangeChanged.on((arg: PlaybackRangeChangedEventArgs) => {
                this.playbackRangeChanges.push(arg);
            })
        );
    }

    /** Empties every recorded array and resets every counter. */
    public clear(): void {
        this.readyCalls = 0;
        this.bankLoadedCalls = 0;
        this.bankInfoEvents = [];
        this.midiLoadedCalls = 0;
        this.soundFontCountChanges = [];
        this.soundFontLoadFailedEvents = [];
        this.midiLoadFailedEvents = [];
        this.positionChanges = [];
        this.stateChanges = [];
        this.playbackEndedCalls = 0;
        this.countInFinishedCalls = 0;
        this.oneTimeFinishedCalls = 0;
        this.playbackRangeChanges = [];
    }

    /** Detaches every subscription. */
    public dispose(): void {
        for (const d of this._disposers) {
            d();
        }
        this._disposers.splice(0, this._disposers.length);
    }
}
