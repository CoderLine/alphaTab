import type { AudioExportChunk } from '@coderline/alphasynth/player/AudioExportChunk';
import type { AudioExporter } from '@coderline/alphasynth/player/AudioExporter';
import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { EntryPointHelpers, LoopbackOutput } from 'test/test-helpers/PlayerLoopback';
import { describe, expect, it } from 'vitest';

/**
 * Output that records what the player sends and lets the test play the worker.
 *
 * @internal
 */
class RecordingOutput implements ISynthOutput {
    readonly sampleRate: number = 44100;
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    sent: Array<AlphaSynthWorkerMessage> = [];

    sendMessage(msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        this.sent.push(msg);
    }

    activate(): void {}

    reply(msg: AlphaSynthWorkerMessage): void {
        this.onMessage!(msg);
    }

    lastExporterId(): number {
        for (let i = this.sent.length - 1; i >= 0; i--) {
            const m = this.sent[i];
            if (m.cmd === 'alphasynth.exporter.create') {
                return m.exporterId;
            }
        }
        return -1;
    }

    count(cmd: string): number {
        return this.sent.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd).length;
    }
}

/**
 * Static helpers for the facade tests: promise chains instead of `await`.
 *
 * @internal
 */
class FacadeHelpers {
    static create(player: SynthPlayer, banks: Array<ArrayBuffer>): Promise<AudioExporter> {
        return player.createAudioExporter(
            EntryPointHelpers.options(banks),
            EntryPointHelpers.events,
            EntryPointHelpers.tempoMap,
            EntryPointHelpers.timeSigMap,
            480,
            960
        );
    }

    /** Renders `exporter` in `ms` requests until the terminal `null`, collecting the chunks. */
    static drain(exporter: AudioExporter, ms: number, into: Array<AudioExportChunk>): Promise<void> {
        return exporter.render(ms).then((chunk: AudioExportChunk | null) => {
            if (chunk === null) {
                return Promise.resolve();
            }
            into.push(chunk);
            return FacadeHelpers.drain(exporter, ms, into);
        });
    }

    static createRejected(created: Promise<AudioExporter>, message: string): Promise<void> {
        return created.then(
            () => {
                expect.fail('the exporter must be rejected');
            },
            (err: Error) => {
                expect(err.message).toBe(message);
            }
        );
    }

    static renderRejected(render: Promise<AudioExportChunk | null>, message: string): Promise<void> {
        return render.then(
            () => {
                expect.fail('the render must be rejected');
            },
            (err: Error) => {
                expect(err.message).toBe(message);
            }
        );
    }

    /** A player on a recording output with an exporter whose creation was acknowledged. */
    static acknowledged(): FacadeSetup {
        const player = new SynthPlayer();
        const out = new RecordingOutput();
        player.connect(out);
        const created = FacadeHelpers.create(player, [new ArrayBuffer(8)]);
        const exporterId = out.lastExporterId();
        out.reply({ cmd: 'alphasynth.exporter.created', exporterId: exporterId });
        return new FacadeSetup(player, out, exporterId, created);
    }
}

/**
 * @internal
 */
class FacadeSetup {
    readonly player: SynthPlayer;
    readonly out: RecordingOutput;
    readonly exporterId: number;
    readonly created: Promise<AudioExporter>;

    constructor(player: SynthPlayer, out: RecordingOutput, exporterId: number, created: Promise<AudioExporter>) {
        this.player = player;
        this.out = out;
        this.exporterId = exporterId;
        this.created = created;
    }
}

describe('AudioExporter facade through SynthPlayer (PAR-120)', () => {
    it('creates an exporter on the worker and renders until null', () => {
        const player = new SynthPlayer();
        player.connect(new LoopbackOutput());
        const chunks: Array<AudioExportChunk> = [];

        return FacadeHelpers.create(player, [EntryPointHelpers.sf2()]).then((exporter: AudioExporter) =>
            FacadeHelpers.drain(exporter, 250, chunks).then(() => {
                // 2 beats at 120 BPM = 1 s of audio in 250 ms requests.
                expect(chunks.length).toBeGreaterThanOrEqual(4);
                expect(chunks.length).toBeLessThanOrEqual(5);
                expect(chunks[0].currentTick).toBe(0);
                expect(chunks[0].currentTimeMs).toBe(0);
                expect(chunks[1].currentTick).toBe(chunks[0].nextTick);
                expect(chunks[0].endTick).toBe(960);
                expect(chunks[0].endTimeMs).toBeCloseTo(1000, 0);
                let frames = 0;
                for (const c of chunks) {
                    frames += c.samples.length / 2;
                }
                expect(frames).toBeGreaterThanOrEqual(44100);
                expect(frames).toBeLessThanOrEqual(44100 + 64);
                exporter.destroy();
            })
        );
    });

    it('exports silence of the song length without banks to inherit', () => {
        const player = new SynthPlayer();
        player.connect(new LoopbackOutput());
        const chunks: Array<AudioExportChunk> = [];

        return FacadeHelpers.create(player, []).then((exporter: AudioExporter) =>
            FacadeHelpers.drain(exporter, 250, chunks).then(() => {
                expect(chunks.length).toBe(4);
                expect(chunks[0].currentTick).toBe(0);
                expect(chunks[3].nextTick).toBeGreaterThanOrEqual(960);
                expect(chunks[0].endTimeMs).toBeCloseTo(1000, 6);
                let frames = 0;
                let peak = 0;
                for (const c of chunks) {
                    frames += c.samples.length / 2;
                    for (let i = 0; i < c.samples.length; i++) {
                        peak = Math.max(peak, Math.abs(c.samples[i]));
                    }
                }
                expect(frames).toBeGreaterThanOrEqual(44100);
                expect(frames).toBeLessThan(44100 + 64);
                expect(peak).toBe(0);
                exporter.destroy();
            })
        );
    });

    it('rejects a render started while another is in flight, then delivers the first chunk', () => {
        const setup = FacadeHelpers.acknowledged();
        return setup.created.then((exporter: AudioExporter) => {
            const first = exporter.render(100);
            return exporter
                .render(100)
                .then(
                    () => {
                        expect.fail('the second render must be rejected');
                    },
                    (err: Error) => {
                        expect(err.message).toBe('render already in progress');
                    }
                )
                .then(() => {
                    expect(setup.out.count('alphasynth.exporter.render')).toBe(1);
                    setup.out.reply({ cmd: 'alphasynth.exporter.rendered', exporterId: setup.exporterId, chunk: null });
                    return first;
                })
                .then((chunk: AudioExportChunk | null) => {
                    expect(chunk).toBeNull();
                });
        });
    });

    it('replays an error that arrives while no render is pending on the next render', () => {
        const setup = FacadeHelpers.acknowledged();
        return setup.created.then((exporter: AudioExporter) => {
            setup.out.reply({ cmd: 'alphasynth.exporter.error', exporterId: setup.exporterId, message: 'boom' });
            return exporter.render(10).then(
                () => {
                    expect.fail('the render must be rejected');
                },
                (err: Error) => {
                    expect(err.message).toBe('boom');
                }
            );
        });
    });

    it('destroy rejects the pending render, disposes on the worker and rejects later renders', () => {
        const setup = FacadeHelpers.acknowledged();
        return setup.created.then((exporter: AudioExporter) => {
            const pending = exporter.render(100);
            exporter.destroy();
            expect(setup.out.count('alphasynth.exporter.dispose')).toBe(1);
            return pending
                .then(
                    () => {
                        expect.fail('the pending render must be rejected');
                    },
                    (err: Error) => {
                        expect(err.message).toBe('exporter destroyed');
                    }
                )
                .then(() =>
                    exporter.render(100).then(
                        () => {
                            expect.fail('later renders must be rejected');
                        },
                        (err: Error) => {
                            expect(err.message).toBe('exporter destroyed');
                        }
                    )
                )
                .then(() => {
                    exporter.destroy();
                    expect(setup.out.count('alphasynth.exporter.dispose')).toBe(1);
                });
        });
    });

    it('destroying the player rejects an exporter being created', () => {
        const player = new SynthPlayer();
        player.connect(new RecordingOutput());
        const created = FacadeHelpers.create(player, []);
        player.destroy();
        return FacadeHelpers.createRejected(created, 'exporter destroyed');
    });

    it('destroying the player rejects the running render and later ones', () => {
        const setup = FacadeHelpers.acknowledged();
        return setup.created.then((exporter: AudioExporter) => {
            const running = exporter.render(100);
            setup.player.destroy();
            return FacadeHelpers.renderRejected(running, 'exporter destroyed').then(() =>
                FacadeHelpers.renderRejected(exporter.render(100), 'exporter destroyed')
            );
        });
    });

    it('rejects an exporter created on a destroyed player', () => {
        const player = new SynthPlayer();
        player.connect(new RecordingOutput());
        player.destroy();
        return FacadeHelpers.createRejected(FacadeHelpers.create(player, []), 'player destroyed');
    });

    it('exporters are created again after the running ones were destroyed', () => {
        const setup = FacadeHelpers.acknowledged();
        return setup.created.then(() => {
            const pending = FacadeHelpers.create(setup.player, []);
            setup.player.destroyAudioExporters();
            const created = FacadeHelpers.create(setup.player, []);
            const exporterId = setup.out.lastExporterId();
            setup.out.reply({ cmd: 'alphasynth.exporter.created', exporterId: exporterId });
            return created.then((exporter: AudioExporter) => {
                expect(exporter.exporterId).toBe(exporterId);
                return FacadeHelpers.createRejected(pending, 'exporter destroyed');
            });
        });
    });
});
