import { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { PlatformBinding } from '@coderline/alphatab/platform/shim/PlatformBinding';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatformFacade } from 'test/TestPlatformFacade';

/**
 * The UI facade of the test API objects: a {@link TestPlatformFacade} and the settings as given, or the defaults.
 * @internal
 */
export class TestUiFacade extends PlatformBinding<unknown> {
    public readonly testPlatform: TestPlatformFacade;

    public constructor(platform: TestPlatformFacade | null = null) {
        const testPlatform = platform ?? new TestPlatformFacade();
        super(testPlatform, raw => (raw instanceof Settings ? raw : new Settings()));
        this.testPlatform = testPlatform;
    }

    /**
     * Creates an API object on `platform`; give its host the size first.
     */
    public static createTestApi(platform: TestPlatformFacade, settings: Settings): AlphaTabApiBase<unknown> {
        return new AlphaTabApiBase<unknown>(new TestUiFacade(platform), settings);
    }
}
