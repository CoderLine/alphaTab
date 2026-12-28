import type { Score } from '@coderline/alphatab/model/Score';
import { TestPlatformFacade } from 'test/TestPlatformFacade';

/**
 * A load the test completes or fails.
 * @internal
 */
export class DeferredLoad {
    public readonly data: string;
    public readonly success: (score: Score) => void;
    public readonly error: (error: Error) => void;

    public constructor(data: string, success: (score: Score) => void, error: (error: Error) => void) {
        this.data = data;
        this.success = success;
        this.error = error;
    }
}

/**
 * A test platform whose loads of strings starting with `deferred:` complete only when the test calls the recorded
 * callbacks. The string `unsupported` is rejected; all other data loads like {@link TestPlatformFacade}.
 * @internal
 */
export class DeferredLoadPlatformFacade extends TestPlatformFacade {
    public readonly loads: DeferredLoad[] = [];

    public constructor() {
        super();
        this.host.width = 800;
    }

    public override load(data: unknown, success: (score: Score) => void, error: (error: Error) => void): boolean {
        if (typeof data === 'string') {
            if (data === 'unsupported') {
                return false;
            }
            if (data.startsWith('deferred:')) {
                this.loads.push(new DeferredLoad(data, success, error));
                return true;
            }
        }
        return super.load(data, success, error);
    }
}
