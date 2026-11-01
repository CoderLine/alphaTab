import { BackingTrackPlayer } from '@coderline/alphatab/synth/BackingTrackPlayer';
import {
    ExternalMediaSynthOutput,
    type IExternalMediaHandler
} from '@coderline/alphatab/synth/ExternalMediaSynthOutput';

/**
 * @internal
 */
export class ExternalMediaPlayer extends BackingTrackPlayer {
    public get handler(): IExternalMediaHandler | undefined {
        return (this.output as ExternalMediaSynthOutput).handler;
    }

    public set handler(value: IExternalMediaHandler | undefined) {
        (this.output as ExternalMediaSynthOutput).handler = value;
    }

    constructor(bufferTimeInMilliseconds: number) {
        super(new ExternalMediaSynthOutput(), bufferTimeInMilliseconds);
    }
}
