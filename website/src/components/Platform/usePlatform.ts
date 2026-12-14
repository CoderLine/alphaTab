import { useCallback, useEffect } from 'react';
import { useHistory } from '@docusaurus/router';
import { createStorageSlot, useStorageSlot } from '@docusaurus/theme-common';
import { useQueryStringValue } from '@docusaurus/theme-common/internal';
import {
    DEFAULT_PLATFORM,
    PLATFORM_QUERY_KEY,
    PLATFORM_STORAGE_KEY,
    toPlatform,
    type PlatformId,
} from './platform';

type History = ReturnType<typeof useHistory>;

function replacePlatformQuery(history: History, platform: PlatformId): void {
    const search = new URLSearchParams(history.location.search);
    search.set(PLATFORM_QUERY_KEY, platform);
    history.replace({ ...history.location, search: search.toString() });
}

/**
 * The selected platform (`?platform=` before the stored choice before `js`) and a setter that
 * stores the choice and writes it into the URL without a navigation. Returns `js` during SSR and
 * hydration; the visible state comes from `<html data-platform>` until then.
 */
export function usePlatform(): [PlatformId, (platform: PlatformId) => void] {
    const history = useHistory();
    const queryValue = toPlatform(useQueryStringValue(PLATFORM_QUERY_KEY));
    const [storedValue, storageSlot] = useStorageSlot(PLATFORM_STORAGE_KEY);
    const platform = queryValue ?? toPlatform(storedValue) ?? DEFAULT_PLATFORM;
    const select = useCallback(
        (next: PlatformId) => {
            replacePlatformQuery(history, next);
            storageSlot.set(next);
        },
        [history, storageSlot]
    );
    return [platform, select];
}

/**
 * Keeps `<html data-platform>` and the stored choice in sync with the URL and with storage
 * changes from `<Tabs groupId="platform">` or other windows. A `?platform=` link is stored, so
 * the reader keeps the platform on the next page. Rendered once in `@theme/Root`.
 */
export function PlatformSync(): null {
    const history = useHistory();
    useEffect(() => {
        const storageSlot = createStorageSlot(PLATFORM_STORAGE_KEY);
        const queryValue = () => toPlatform(new URLSearchParams(history.location.search).get(PLATFORM_QUERY_KEY));
        const apply = () => {
            const fromQuery = queryValue();
            if (fromQuery && fromQuery !== storageSlot.get()) {
                storageSlot.set(fromQuery);
            }
            document.documentElement.dataset.platform = fromQuery ?? toPlatform(storageSlot.get()) ?? DEFAULT_PLATFORM;
        };
        apply();
        const unlistenHistory = history.listen(apply);
        const unlistenStorage = storageSlot.listen((event) => {
            const stored = toPlatform(event.newValue);
            const fromQuery = queryValue();
            if (stored && fromQuery && stored !== fromQuery) {
                replacePlatformQuery(history, stored);
            } else {
                apply();
            }
        });
        return () => {
            unlistenHistory();
            unlistenStorage();
        };
    }, [history]);
    return null;
}
