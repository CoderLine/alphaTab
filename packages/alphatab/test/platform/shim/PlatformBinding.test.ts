import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { Completion } from 'test/Completion';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

/**
 * The legacy scroll members of the UI facade on platforms without a scroll element of their own: the root container
 * is the scroll container, as in 1.9.
 */
describe('PlatformBindingTests', () => {
    async function createApi(platform: TestPlatformFacade): Promise<AlphaTabApiBase<unknown>> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.Disabled;
        platform.host.width = 600;
        platform.host.height = 200;
        const api = TestUiFacade.createTestApi(platform, settings);
        const rendered = new Completion<boolean>();
        api.postRenderFinished.on(() => rendered.resolve(true));
        api.error.on(e => rendered.reject(e));
        let tex = '';
        for (let i = 0; i < 16; i++) {
            tex += 'C4 D4 E4 F4 | ';
        }
        api.tex(tex);
        await rendered.promise;
        return api;
    }

    it('the-scroll-container-is-the-root-container', async () => {
        const api = await createApi(new TestPlatformFacade());
        expect(api.uiFacade.getScrollContainer()).toBe(api.container);
        expect(api.uiFacade.rootContainer).toBe(api.container);
        api.destroy();
    });

    it('root-container-scroll-offsets-are-those-of-the-host', async () => {
        const platform = new TestPlatformFacade();
        const api = await createApi(platform);
        const container = api.container;

        container.scrollTop = 120;
        container.scrollLeft = 30;
        expect(platform.host.scrollY).toBe(120);
        expect(platform.host.scrollX).toBe(30);

        platform.host.scrollY = 45;
        platform.host.scrollX = 5;
        expect(container.scrollTop).toBe(45);
        expect(container.scrollLeft).toBe(5);

        api.destroy();
    });

    it('scroll-members-scroll-the-host-for-the-root-container', async () => {
        const platform = new TestPlatformFacade();
        const api = await createApi(platform);
        const facade = api.uiFacade;

        facade.scrollToY(api.container, 80, 0);
        facade.scrollToX(api.container, 15, 0);
        expect(platform.host.scrollY).toBe(80);
        expect(platform.host.scrollX).toBe(15);
        expect(api.container.scrollTop).toBe(80);

        // like 1.9, any container scrolls the one viewport of the host
        facade.scrollToY(api.canvasElement, 20, 0);
        expect(platform.host.scrollY).toBe(20);

        api.destroy();
    });

    it('offsets-of-containers', async () => {
        const platform = new TestPlatformFacade();
        const api = await createApi(platform);
        platform.host.contentLeft = 7;
        platform.host.contentTop = 9;
        const facade = api.uiFacade;
        const canvas = api.canvasElement;

        const atOrigin = facade.getOffset(null, canvas);
        expect([atOrigin.x, atOrigin.y, atOrigin.w, atOrigin.h]).toEqual([0, 0, canvas.width, canvas.height]);

        const inScroll = facade.getOffset(facade.getScrollContainer(), canvas);
        expect([inScroll.x, inScroll.y, inScroll.w, inScroll.h]).toEqual([7, 9, canvas.width, canvas.height]);

        const root = facade.getOffset(null, api.container);
        expect([root.x, root.y, root.w, root.h]).toEqual([0, 0, 600, 200]);

        api.destroy();
    });
});
