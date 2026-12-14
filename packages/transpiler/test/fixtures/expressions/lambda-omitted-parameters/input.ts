/**
 * A callback written with fewer parameters than the program's function type declares.
 * @public
 */
export class BeatSource {
    private _onBeat: ((beat: number, tick: number) => void) | null = null;

    public setOnBeat(handler: (beat: number, tick: number) => void): void {
        this._onBeat = handler;
    }

    public countBeats(): number[] {
        const beats: number[] = [];
        this.setOnBeat(() => beats.push(1));
        this.setOnBeat(beat => beats.push(beat));
        return beats.map(b => b * 2);
    }
}

/**
 * @public
 */
export class NoOpCallbacks {
    public run(configure: (beat: number) => void): void {
        configure(1);
    }

    public noop(): void {
        this.run(() => undefined);
    }
}
