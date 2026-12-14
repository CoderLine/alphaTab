import type { AlphaTabApi, Settings } from '@coderline/alphatab';
import {
    AlphaTabHost,
    AlphaTabProvider,
    type AlphaTabProviderHandle,
    type AlphaTabProviderProps,
    useAlphaTabApi,
    useAlphaTabElements,
    useAlphaTabEvent,
    useAlphaTabEventValue
} from '@coderline/alphatab-react';
import { Activity, act, Component, createRef, type ReactNode, StrictMode, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeEmitter {
    readonly listeners: Set<(arg?: unknown) => void>;
    onCalls: number;
    trigger(arg?: unknown): void;
}

interface FakeApi {
    readonly id: number;
    readonly element: HTMLElement;
    readonly settings: FakeSettings;
    /** The settings passed to the constructor, without `player.scrollElement`. */
    readonly initialSettings: unknown;
    /** The mount element's text at construction. */
    readonly initialText: string;
    destroyed: boolean;
    score: { tracks: unknown[] } | null;
    playerState: number;
    readyForPlayback: boolean;
    readonly scoreLoaded: FakeEmitter;
    readonly playerReady: FakeEmitter;
    readonly playerStateChanged: FakeEmitter;
    readonly renderStarted: FakeEmitter;
    readonly updateSettings: ReturnType<typeof vi.fn>;
    readonly render: ReturnType<typeof vi.fn>;
    readonly load: ReturnType<typeof vi.fn>;
    readonly tex: ReturnType<typeof vi.fn>;
    readonly renderScore: ReturnType<typeof vi.fn>;
}

interface FakeSettings {
    core: { file: string | null; tex: boolean; tracks: unknown };
    player: { scrollElement: unknown; scrollMode: number };
    display: { scale: number };
    readonly patches: unknown[];
}

const fake = vi.hoisted(() => {
    const state = {
        log: [] as string[],
        apis: [] as FakeApi[]
    };
    return state;
});

vi.mock('@coderline/alphatab', () => {
    const noArg = Symbol('no argument');

    /**
     * Like alphaTab's emitters, `replay` yields what a new listener receives right away: `null` for
     * nothing, `noArg` for a call without argument.
     */
    class EventEmitter {
        public readonly listeners = new Set<(arg?: unknown) => void>();
        public onCalls = 0;
        public constructor(private readonly _replay?: () => unknown) {}
        public on(listener: (arg?: unknown) => void) {
            this.onCalls++;
            this.listeners.add(listener);
            const replayed = this._replay?.() ?? null;
            if (replayed !== null) {
                listener(replayed === noArg ? undefined : replayed);
            }
            return () => {
                this.listeners.delete(listener);
            };
        }
        public off(listener: (arg?: unknown) => void) {
            this.listeners.delete(listener);
        }
        public trigger(arg?: unknown) {
            for (const listener of [...this.listeners]) {
                listener(arg);
            }
        }
    }

    function merge(target: Record<string, unknown>, patch: Record<string, unknown>) {
        for (const [key, value] of Object.entries(patch)) {
            if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Map)) {
                target[key] ??= {};
                merge(target[key] as Record<string, unknown>, value as Record<string, unknown>);
            } else {
                target[key] = value;
            }
        }
    }

    class Settings {
        public core = { file: null as string | null, tex: false, tracks: null as unknown };
        public player = { scrollElement: 'html,body' as unknown, scrollMode: 0 };
        public display = { scale: 1 };
        public readonly patches: unknown[] = [];
        public fillFromJson(json: Record<string, unknown>) {
            this.patches.push(json);
            merge(this as unknown as Record<string, unknown>, json);
        }
    }

    class AlphaTabApi {
        public readonly id: number;
        public readonly initialSettings: unknown;
        public readonly initialText: string;
        public destroyed = false;
        public score: { tracks: unknown[] } | null = null;
        public playerState = 0;
        public readyForPlayback = false;
        public midiInfo: unknown = null;
        public readonly scoreLoaded = new EventEmitter(() => this.score);
        public readonly midiLoaded = new EventEmitter(() => this.midiInfo);
        public readonly playerReady = new EventEmitter(() => (this.readyForPlayback ? noArg : null));
        public readonly playerStateChanged = new EventEmitter(() => ({ state: this.playerState, stopped: false }));
        public readonly playerPositionChanged = new EventEmitter(() => ({ currentTime: 0, endTime: 0 }));
        public readonly renderStarted = new EventEmitter();
        public readonly renderFinished = new EventEmitter();
        public readonly error = new EventEmitter();
        public readonly updateSettings = vi.fn(() => fake.log.push(`updateSettings ${this.id}`));
        public readonly render = vi.fn(() => fake.log.push(`render ${this.id}`));
        public readonly load = vi.fn((data: unknown, tracks?: number[]) => {
            fake.log.push(`load ${this.id} ${String(data)} ${JSON.stringify(tracks)}`);
            this.renderStarted.trigger(false);
            return true;
        });
        public readonly tex = vi.fn((tex: string, tracks?: number[]) => {
            fake.log.push(`tex ${this.id} ${tex} ${JSON.stringify(tracks)}`);
            this.renderStarted.trigger(false);
        });
        public readonly renderScore = vi.fn((score: unknown, tracks?: number[]) => {
            fake.log.push(`renderScore ${this.id} ${score === this.score} ${JSON.stringify(tracks)}`);
        });

        public constructor(
            public readonly element: HTMLElement,
            public readonly settings: Settings
        ) {
            this.id = fake.apis.length + 1;
            this.initialSettings = JSON.parse(
                JSON.stringify({ ...settings, player: { ...settings.player, scrollElement: undefined } })
            );
            this.initialText = element.textContent ?? '';
            fake.apis.push(this as unknown as FakeApi);
            fake.log.push(`construct ${this.id}`);
        }

        public destroy() {
            this.destroyed = true;
            fake.log.push(`destroy ${this.id}`);
        }
    }

    return { AlphaTabApi, Settings };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: { root: Root; container: HTMLElement }[] = [];

/** Mounts `ui` into a new container in `document.body`; {@link cleanup} unmounts it. */
function render(ui: ReactNode) {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    mounted.push({ root, container });
    act(() => root.render(ui));
    return {
        rerender: (next: ReactNode) => act(() => root.render(next)),
        unmount: () => act(() => root.unmount())
    };
}

function cleanup() {
    for (const { root, container } of mounted.splice(0)) {
        act(() => root.unmount());
        container.remove();
    }
}

function liveApis(): FakeApi[] {
    return fake.apis.filter(api => !api.destroyed);
}

function nextFrame() {
    return act(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
}

/** Lets deferred destruction run. */
function settle() {
    return act(async () => {});
}

function asFake(api: AlphaTabApi | null): FakeApi | null {
    return api as unknown as FakeApi | null;
}

function Player(props: AlphaTabProviderProps & { hostKey?: string }) {
    const { hostKey, children, ...providerProps } = props;
    return (
        <StrictMode>
            <AlphaTabProvider {...providerProps}>
                <AlphaTabHost key={hostKey} className="scroll" mountClassName="mount" />
                {children}
            </AlphaTabProvider>
        </StrictMode>
    );
}

beforeEach(() => {
    fake.log.length = 0;
    fake.apis.length = 0;
});

afterEach(() => {
    cleanup();
});

describe('AlphaTabProvider', () => {
    it('keeps exactly one live API under StrictMode and provides it', () => {
        const seen: (FakeApi | null)[] = [];
        function Probe() {
            seen.push(asFake(useAlphaTabApi()));
            return null;
        }
        render(
            <Player>
                <Probe />
            </Player>
        );

        // The host's elements arrive after StrictMode's mount/unmount/mount cycle, so it creates one instance.
        expect(fake.apis).toHaveLength(1);
        expect(liveApis()).toHaveLength(1);
        const live = liveApis()[0];
        expect(seen[seen.length - 1]).toBe(live);
        expect(live.element.className).toBe('mount');
        expect(live.element.closest('.scroll')).not.toBeNull();
    });

    it('runs the onApi cleanup before destroying the API', async () => {
        const onApi = vi.fn((api: AlphaTabApi) => {
            const id = asFake(api)!.id;
            fake.log.push(`onApi ${id}`);
            return () => {
                fake.log.push(`cleanup ${id} destroyed=${asFake(api)!.destroyed}`);
            };
        });
        const { unmount } = render(<Player onApi={onApi} />);
        const live = liveApis()[0];
        unmount();
        await settle();

        expect(liveApis()).toHaveLength(0);
        expect(fake.log.slice(-3)).toEqual([
            `onApi ${live.id}`,
            `cleanup ${live.id} destroyed=false`,
            `destroy ${live.id}`
        ]);
        for (const api of fake.apis) {
            const cleanupAt = fake.log.indexOf(`cleanup ${api.id} destroyed=false`);
            expect(cleanupAt).toBeGreaterThan(fake.log.indexOf(`onApi ${api.id}`));
            expect(cleanupAt).toBeLessThan(fake.log.indexOf(`destroy ${api.id}`));
        }
    });

    describe('destroys an instance after the effect cleanups that use it', () => {
        function User({ name }: { name: string }) {
            const api = useAlphaTabApi();
            useEffect(() => {
                if (!api) {
                    return;
                }
                const used = asFake(api)!;
                fake.log.push(`${name} uses ${used.id}`);
                return () => {
                    fake.log.push(`${name} cleanup ${used.id} destroyed=${used.destroyed}`);
                };
            }, [api, name]);
            return null;
        }

        function expectCleanupBeforeDestroy(id: number) {
            const destroyAt = fake.log.indexOf(`destroy ${id}`);
            expect(destroyAt).toBeGreaterThan(-1);
            for (const name of ['child', 'grandchild']) {
                const cleanupAt = fake.log.indexOf(`${name} cleanup ${id} destroyed=false`);
                expect(cleanupAt).toBeGreaterThan(-1);
                expect(cleanupAt).toBeLessThan(destroyAt);
            }
        }

        function Tree(props: { hostKey?: string; withHost?: boolean }) {
            const { hostKey, withHost = true } = props;
            return (
                <StrictMode>
                    <AlphaTabProvider>
                        {withHost && <AlphaTabHost key={hostKey} />}
                        <User name="child" />
                        <section>
                            <User name="grandchild" />
                        </section>
                    </AlphaTabProvider>
                </StrictMode>
            );
        }

        it('when the provider unmounts', async () => {
            const { unmount } = render(<Tree />);
            const live = liveApis()[0];
            unmount();
            expect(live.destroyed).toBe(false);
            await settle();
            expectCleanupBeforeDestroy(live.id);
        });

        it('when the host unmounts', async () => {
            const ref = createRef<AlphaTabProviderHandle>();
            const { rerender } = render(
                <AlphaTabProvider ref={ref}>
                    <AlphaTabHost />
                    <User name="child" />
                    <User name="grandchild" />
                </AlphaTabProvider>
            );
            const live = liveApis()[0];
            const handle = ref.current;
            expect(asFake(handle!.api)).toBe(live);

            rerender(
                <AlphaTabProvider ref={ref}>
                    <User name="child" />
                    <User name="grandchild" />
                </AlphaTabProvider>
            );
            await settle();

            expectCleanupBeforeDestroy(live.id);
            expect(ref.current).toBe(handle);
            expect(handle!.api).toBeNull();
            expect(liveApis()).toHaveLength(0);
        });

        it('when the host is replaced', async () => {
            const { rerender } = render(<Tree hostKey="a" />);
            const first = liveApis()[0];
            rerender(<Tree hostKey="b" />);
            await settle();

            expectCleanupBeforeDestroy(first.id);
            const second = liveApis()[0];
            expect(second).not.toBe(first);
            expect(fake.log).toContain(`child uses ${second.id}`);
        });

        it('before a successor is created on the same mount element', async () => {
            function Hideable({ mode }: { mode: 'visible' | 'hidden' }) {
                return (
                    <Activity mode={mode}>
                        <Tree />
                    </Activity>
                );
            }
            const { rerender } = render(<Hideable mode="visible" />);
            const first = liveApis()[0];
            rerender(<Hideable mode="hidden" />);
            rerender(<Hideable mode="visible" />);
            await settle();

            const second = fake.apis[fake.apis.length - 1];
            expect(second).not.toBe(first);
            expect(second.element).toBe(first.element);
            expect(fake.log.indexOf(`destroy ${first.id}`)).toBeLessThan(fake.log.indexOf(`construct ${second.id}`));
            expect(liveApis()).toEqual([second]);
        });
    });

    it('destroys the instance and rethrows when onApi throws', async () => {
        const errors: unknown[] = [];
        class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
            public override state = { failed: false };
            public static getDerivedStateFromError() {
                return { failed: true };
            }
            public override componentDidCatch(error: unknown) {
                errors.push(error);
            }
            public override render() {
                return this.state.failed ? null : this.props.children;
            }
        }
        vi.spyOn(console, 'error').mockImplementation(() => {});
        render(
            <Boundary>
                <Player
                    onApi={() => {
                        throw new Error('onApi failed');
                    }}
                />
            </Boundary>
        );
        await settle();
        vi.mocked(console.error).mockRestore();

        expect(errors).toEqual([new Error('onApi failed')]);
        expect(fake.apis.length).toBeGreaterThan(0);
        expect(liveApis()).toHaveLength(0);
    });

    it('drops a pending settings frame when the API goes away', async () => {
        const { rerender, unmount } = render(<Player settings={{ display: { scale: 1 } }} />);
        const live = liveApis()[0];
        rerender(<Player settings={{ display: { scale: 2 } }} />);
        unmount();
        await nextFrame();
        expect(live.updateSettings).not.toHaveBeenCalled();
        expect(live.destroyed).toBe(true);
    });

    it('applies configureSettings and then settings before construction', () => {
        let scrollElementSeen: unknown;
        const configureSettings = (settings: Settings) => {
            scrollElementSeen = settings.player.scrollElement;
            settings.display.scale = 2;
            settings.player.scrollMode = 1;
        };
        render(<Player configureSettings={configureSettings} settings={{ display: { scale: 3 } }} />);

        const live = liveApis()[0];
        expect(scrollElementSeen).toBe(live.element.closest('.scroll'));
        expect(live.settings.player.scrollElement).toBe(scrollElementSeen);
        expect(live.initialSettings).toMatchObject({ player: { scrollMode: 1 }, display: { scale: 3 } });
    });

    describe('sources', () => {
        function loads() {
            return fake.log.filter(entry => /^(load|tex|renderScore) /.test(entry));
        }

        it('loads the source through the API, not through core settings', () => {
            render(<Player file="song.gp" tracks={[0, 2]} />);
            const live = liveApis()[0];
            expect(live.initialSettings).toMatchObject({ core: { file: null, tex: false, tracks: null } });
            expect(loads()).toEqual([`load ${live.id} song.gp [0,2]`]);
        });

        it('loads alphaTex without touching the mount element', () => {
            render(<Player tex="\title Test ." />);
            const live = liveApis()[0];
            expect(live.initialText).toBe('');
            expect(loads()).toEqual([`tex ${live.id} \\title Test . undefined`]);
        });

        it('loads after the descendants have subscribed', () => {
            const started = vi.fn();
            function Listener() {
                useAlphaTabEvent('renderStarted', started);
                return null;
            }
            render(
                <Player tex="\title Test .">
                    <Listener />
                </Player>
            );
            expect(started).toHaveBeenCalledTimes(1);
        });

        it('prefers file over tex and warns about both', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            render(<Player file="song.gp" tex="\title Test ." />);
            const live = liveApis()[0];
            expect(loads()).toEqual([`load ${live.id} song.gp undefined`]);
            expect(warn).toHaveBeenCalledWith(expect.stringContaining('both file and tex'));
            warn.mockRestore();
        });

        it('falls back to tex when file is empty', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            render(<Player file="" tex="\title Test ." />);
            const live = liveApis()[0];
            expect(loads()).toEqual([`tex ${live.id} \\title Test . undefined`]);
            expect(warn).not.toHaveBeenCalled();
            warn.mockRestore();
        });

        it('loads nothing without a source', () => {
            render(<Player tracks="all" />);
            expect(loads()).toEqual([]);
        });

        it('reloads when the source changes and skips unchanged values', () => {
            const { rerender } = render(<Player file="a.gp" tracks={[1]} />);
            const live = liveApis()[0];
            rerender(<Player file="a.gp" tracks={[1]} />);
            rerender(<Player file="b.gp" tracks={[1]} />);
            rerender(<Player tex="\title T ." tracks={[1]} />);
            rerender(<Player tex="\title T ." tracks={[1]} />);
            rerender(<Player tracks={[1]} />);
            expect(fake.apis).toEqual([live]);
            expect(loads()).toEqual([
                `load ${live.id} a.gp [1]`,
                `load ${live.id} b.gp [1]`,
                `tex ${live.id} \\title T . [1]`
            ]);
        });

        it('re-renders the displayed score when only the tracks change', () => {
            const { rerender } = render(<Player file="a.gp" tracks={[0]} />);
            const live = liveApis()[0];
            rerender(<Player file="a.gp" tracks={2} />);
            live.score = { tracks: [] };
            rerender(<Player file="a.gp" tracks={[2]} />);
            rerender(<Player file="a.gp" tracks="all" />);
            rerender(<Player file="a.gp" />);
            expect(loads()).toEqual([
                `load ${live.id} a.gp [0]`,
                `renderScore ${live.id} true [-1]`,
                `renderScore ${live.id} true undefined`
            ]);
        });

        it('loads the source again for a new instance', () => {
            const { rerender } = render(<Player file="a.gp" hostKey="a" />);
            const first = liveApis()[0];
            rerender(<Player file="a.gp" hostKey="b" />);
            const second = liveApis()[0];
            expect(second).not.toBe(first);
            expect(loads()).toEqual([`load ${first.id} a.gp undefined`, `load ${second.id} a.gp undefined`]);
        });
    });

    it('patches changed settings without recreating the API', async () => {
        const { rerender } = render(<Player settings={{ display: { scale: 1.5 } }} />);
        const live = liveApis()[0];
        const constructed = fake.apis.length;
        live.score = { tracks: [] };

        rerender(<Player settings={{ display: { scale: 1.5 } }} />);
        await nextFrame();
        expect(live.updateSettings).not.toHaveBeenCalled();

        rerender(<Player settings={{ display: { scale: 2 } }} />);
        rerender(<Player settings={{ display: { scale: 2.5 } }} />);
        await nextFrame();

        expect(fake.apis).toHaveLength(constructed);
        expect(liveApis()).toEqual([live]);
        expect(live.settings.display.scale).toBe(2.5);
        expect(live.updateSettings).toHaveBeenCalledTimes(1);
        expect(live.render).toHaveBeenCalledTimes(1);
    });

    it('applies only the changed settings and keeps runtime changes to the others', async () => {
        const element = document.createElement('div');
        const elements = new Map([['a', true]]);
        const props = (scale: number, map: Map<string, boolean>) => ({
            settings: {
                display: { scale },
                player: { scrollMode: 1, scrollElement: element },
                notation: { elements: map }
            } as AlphaTabProviderProps['settings']
        });
        const { rerender } = render(<Player {...props(1, elements)} />);
        const live = liveApis()[0];
        live.score = { tracks: [] };
        live.settings.player.scrollMode = 2;
        const patches = live.settings.patches.length;

        rerender(<Player {...props(1, new Map(elements))} />);
        await nextFrame();
        expect(live.settings.patches).toHaveLength(patches);
        expect(live.updateSettings).not.toHaveBeenCalled();

        rerender(<Player {...props(2, new Map([['a', false]]))} />);
        await nextFrame();
        expect(live.settings.patches.slice(patches)).toEqual([
            { display: { scale: 2 }, notation: { elements: new Map([['a', false]]) } }
        ]);
        expect(live.settings.player.scrollMode).toBe(2);
        expect(live.updateSettings).toHaveBeenCalledTimes(1);
        expect(live.render).toHaveBeenCalledTimes(1);
    });

    it('applies settings changed before the API exists at construction', () => {
        function Late({ scale, withHost }: { scale: number; withHost: boolean }) {
            return (
                <StrictMode>
                    <AlphaTabProvider settings={{ display: { scale } }}>
                        {withHost && <AlphaTabHost />}
                    </AlphaTabProvider>
                </StrictMode>
            );
        }
        const { rerender } = render(<Late scale={1} withHost={false} />);
        rerender(<Late scale={2} withHost={false} />);
        rerender(<Late scale={2} withHost={true} />);
        const live = liveApis()[0];
        expect(live.initialSettings).toMatchObject({ display: { scale: 2 } });
        expect(live.settings.patches).toEqual([{ display: { scale: 2 } }]);
    });

    it('updates settings without rendering while no score is loaded', async () => {
        const { rerender } = render(<Player settings={{ display: { scale: 1 } }} />);
        const live = liveApis()[0];
        rerender(<Player settings={{ display: { scale: 2 } }} />);
        await nextFrame();
        expect(live.updateSettings).toHaveBeenCalledTimes(1);
        expect(live.render).not.toHaveBeenCalled();
    });

    it('recreates the API when the host element changes', () => {
        const { rerender } = render(<Player hostKey="a" />);
        const first = liveApis()[0];

        rerender(<Player hostKey="b" />);

        expect(first.destroyed).toBe(true);
        expect(liveApis()).toHaveLength(1);
        const second = liveApis()[0];
        expect(second).not.toBe(first);
        expect(second.element.isConnected).toBe(true);
        expect(first.element.isConnected).toBe(false);
    });

    it('destroys the API on unmount and exposes it through the ref until then', async () => {
        const ref = createRef<AlphaTabProviderHandle>();
        const { unmount } = render(
            <StrictMode>
                <AlphaTabProvider ref={ref}>
                    <AlphaTabHost />
                </AlphaTabProvider>
            </StrictMode>
        );
        const live = liveApis()[0];
        expect(asFake(ref.current!.api)).toBe(live);

        unmount();
        expect(ref.current).toBeNull();
        await settle();

        expect(live.destroyed).toBe(true);
        expect(liveApis()).toHaveLength(0);
    });

    it('accepts the host deep in the tree and exposes its elements', () => {
        let elements: ReturnType<typeof useAlphaTabElements> | undefined;
        function Probe() {
            elements = useAlphaTabElements();
            return null;
        }
        render(
            <StrictMode>
                <AlphaTabProvider>
                    <section>
                        <div>
                            <AlphaTabHost className="scroll" overlay={<Probe />} />
                        </div>
                    </section>
                </AlphaTabProvider>
            </StrictMode>
        );
        const live = liveApis()[0];
        expect(elements!.mountElement).toBe(live.element);
        expect(elements!.scrollElement).toBe(live.element.closest('.scroll'));
    });

    it('renders on the server without creating an API', () => {
        const html = renderToString(
            <AlphaTabProvider tex="\title Test .">
                <AlphaTabHost className="scroll" />
            </AlphaTabProvider>
        );
        expect(html).toContain('class="scroll"');
        expect(fake.apis).toHaveLength(0);
    });
});

describe('AlphaTabHost', () => {
    it('passes HTML attributes to the scroll element', () => {
        const onScroll = vi.fn();
        render(
            <StrictMode>
                <AlphaTabProvider>
                    <AlphaTabHost
                        id="score"
                        className="scroll"
                        style={{ height: '300px', overflow: 'auto' }}
                        aria-label="Score"
                        tabIndex={0}
                        onScroll={onScroll}
                        mountClassName="mount"
                    />
                </AlphaTabProvider>
            </StrictMode>
        );
        const live = liveApis()[0];
        const scroll = live.element.closest('.scroll') as HTMLElement;
        expect(live.settings.player.scrollElement).toBe(scroll);
        expect(scroll.id).toBe('score');
        expect(scroll.style.height).toBe('300px');
        expect(scroll.style.overflow).toBe('auto');
        expect(scroll.getAttribute('aria-label')).toBe('Score');
        expect(scroll.tabIndex).toBe(0);
        scroll.dispatchEvent(new Event('scroll'));
        expect(onScroll).toHaveBeenCalledTimes(1);
        expect(live.element.className).toBe('mount');
    });

    it('warns when a provider gets a second host', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { rerender } = render(
            <StrictMode>
                <AlphaTabProvider>
                    <AlphaTabHost />
                </AlphaTabProvider>
            </StrictMode>
        );
        expect(warn).not.toHaveBeenCalled();
        rerender(
            <StrictMode>
                <AlphaTabProvider>
                    <AlphaTabHost />
                    <AlphaTabHost />
                </AlphaTabProvider>
            </StrictMode>
        );
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('one <AlphaTabHost>'));
        warn.mockRestore();
    });
});

describe('useAlphaTabEvent', () => {
    function Listener({ onScore }: { onScore: (score: unknown) => void }) {
        useAlphaTabEvent('scoreLoaded', score => onScore(score));
        return null;
    }

    it('calls the latest handler without resubscribing', () => {
        const first = vi.fn();
        const second = vi.fn();
        const { rerender } = render(
            <Player>
                <Listener onScore={first} />
            </Player>
        );
        const live = liveApis()[0];
        const subscriptions = live.scoreLoaded.onCalls;
        expect(live.scoreLoaded.listeners.size).toBe(1);

        rerender(
            <Player>
                <Listener onScore={second} />
            </Player>
        );
        live.scoreLoaded.trigger('score');

        expect(live.scoreLoaded.onCalls).toBe(subscriptions);
        expect(live.scoreLoaded.listeners.size).toBe(1);
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledWith('score');
    });

    it('unsubscribes on unmount', () => {
        const { unmount } = render(
            <Player>
                <Listener onScore={() => {}} />
            </Player>
        );
        const live = liveApis()[0];
        unmount();
        expect(live.scoreLoaded.listeners.size).toBe(0);
    });

    it('subscribes to an explicit API outside a provider', () => {
        const handler = vi.fn();
        let api: FakeApi | null = null;
        function Capture() {
            api = asFake(useAlphaTabApi());
            return null;
        }
        function Outside({ target }: { target: FakeApi | null }) {
            useAlphaTabEvent(target as unknown as AlphaTabApi | null, 'scoreLoaded', handler);
            return null;
        }
        const { rerender } = render(
            <>
                <Player>
                    <Capture />
                </Player>
                <Outside target={null} />
            </>
        );
        rerender(
            <>
                <Player>
                    <Capture />
                </Player>
                <Outside target={api} />
            </>
        );
        api!.scoreLoaded.trigger('score');
        expect(handler).toHaveBeenCalledWith('score');
    });

    it('requires a provider for the context form', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(() => render(<Listener onScore={() => {}} />)).toThrow(/inside <AlphaTabProvider>/);
        vi.mocked(console.error).mockRestore();
    });

    it('reports a throwing handler without stopping the other listeners', () => {
        const reported = vi.fn();
        vi.stubGlobal('reportError', reported);
        const failure = new Error('handler failed');
        const after = vi.fn();
        render(
            <Player>
                <Listener
                    onScore={() => {
                        throw failure;
                    }}
                />
                <Listener onScore={after} />
            </Player>
        );
        const live = liveApis()[0];
        live.scoreLoaded.trigger('score');
        vi.unstubAllGlobals();

        expect(reported).toHaveBeenCalledWith(failure);
        expect(after).toHaveBeenCalledWith('score');
    });

    it('receives the replay of an already loaded score on every subscription', () => {
        const onScore = vi.fn();
        function Toggle({ show }: { show: boolean }) {
            return show ? <Listener onScore={onScore} /> : null;
        }
        const { rerender } = render(
            <Player>
                <Toggle show={false} />
            </Player>
        );
        const score = { tracks: [] };
        liveApis()[0].score = score;
        rerender(
            <Player>
                <Toggle show={true} />
            </Player>
        );
        // StrictMode subscribes, unsubscribes and subscribes again on mount
        expect(onScore.mock.calls).toEqual([[score], [score]]);
    });
});

describe('useAlphaTabEventValue', () => {
    it('reads the initial value and follows the event', () => {
        const values: (number | undefined)[] = [];
        function State() {
            const api = useAlphaTabApi();
            values.push(
                useAlphaTabEventValue(
                    api,
                    'playerStateChanged',
                    e => e.state,
                    a => a.playerState
                )
            );
            return null;
        }
        render(
            <Player>
                <State />
            </Player>
        );
        const live = liveApis()[0];
        expect(values[0]).toBeUndefined();
        expect(values[values.length - 1]).toBe(0);

        act(() => live.playerStateChanged.trigger({ state: 1 }));
        expect(values[values.length - 1]).toBe(1);
    });

    it('returns undefined on the server', () => {
        function State() {
            const value = useAlphaTabEventValue(
                null,
                'playerStateChanged',
                e => e.state,
                a => a.playerState
            );
            return <span>{String(value)}</span>;
        }
        expect(renderToString(<State />)).toContain('undefined');
    });

    it('takes the API from the provider in the context form', () => {
        let value: number | undefined;
        function State() {
            value = useAlphaTabEventValue('playerStateChanged', e => e.state * 10);
            return null;
        }
        render(
            <Player>
                <State />
            </Player>
        );
        const live = liveApis()[0];
        // playerStateChanged replays the current state on subscription
        expect(value).toBe(0);
        act(() => live.playerStateChanged.trigger({ state: 2 }));
        expect(value).toBe(20);
    });

    it('is undefined without read until the event fires', () => {
        let value: number | undefined;
        function Tracks() {
            value = useAlphaTabEventValue('scoreLoaded', score => score.tracks.length);
            return null;
        }
        render(
            <Player>
                <Tracks />
            </Player>
        );
        const live = liveApis()[0];
        expect(value).toBeUndefined();
        act(() => live.scoreLoaded.trigger({ tracks: [1, 2] }));
        expect(value).toBe(2);
    });

    it('uses the replayed value of an already loaded score', () => {
        let value: number | undefined;
        function Tracks({ show }: { show: boolean }) {
            return show ? <Count /> : null;
        }
        function Count() {
            value = useAlphaTabEventValue('scoreLoaded', score => score.tracks.length);
            return null;
        }
        const { rerender } = render(
            <Player>
                <Tracks show={false} />
            </Player>
        );
        liveApis()[0].score = { tracks: [1, 2, 3] };
        rerender(
            <Player>
                <Tracks show={true} />
            </Player>
        );
        expect(value).toBe(3);
    });

    it('derives again when select changes without an event', () => {
        let value: number | undefined;
        function State({ factor }: { factor: number }) {
            value = useAlphaTabEventValue('playerStateChanged', e => e.state * factor);
            return null;
        }
        const { rerender } = render(
            <Player>
                <State factor={1} />
            </Player>
        );
        const live = liveApis()[0];
        act(() => live.playerStateChanged.trigger({ state: 3 }));
        expect(value).toBe(3);
        rerender(
            <Player>
                <State factor={2} />
            </Player>
        );
        expect(value).toBe(6);
    });

    it('requires a provider for the context form', () => {
        function State() {
            useAlphaTabEventValue('playerStateChanged', e => e.state);
            return null;
        }
        vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(() => render(<State />)).toThrow(/inside <AlphaTabProvider>/);
        vi.mocked(console.error).mockRestore();
    });
});
