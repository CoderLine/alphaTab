import type React from 'react';
import { useId } from 'react';
import clsx from 'clsx';
import { useBaseUrlUtils } from '@docusaurus/useBaseUrl';
import {
    PLATFORM_LABELS,
    PLATFORMS,
    toPlatform,
    type PlatformId,
    type PlatformSwitchVariant,
} from './platform';
import { usePlatform } from './usePlatform';
import styles from './styles.module.scss';

export { PLATFORMS, PLATFORM_LABELS, type PlatformId, type PlatformSwitchVariant } from './platform';
export { usePlatform } from './usePlatform';

function parsePlatforms(only: string): PlatformId[] {
    const tokens = only.split(/\s+/).filter(Boolean);
    const platforms = tokens.map(toPlatform);
    if (tokens.length === 0 || platforms.includes(null)) {
        throw new Error(`<Platform only="${only}">: expected a space-separated list of ${PLATFORMS.join(', ')}`);
    }
    return platforms as PlatformId[];
}

export interface PlatformProps {
    /** Space-separated platforms that show this block, e.g. `"js"` or `"net kotlin"`. */
    only: string;
    children: React.ReactNode;
}

/**
 * Content for some platforms only. Every block is in the HTML; CSS shows the ones matching
 * `<html data-platform>` (or `js` while the attribute is missing). Never put headings inside:
 * the table of contents lists them for every platform.
 */
export function Platform({ only, children }: PlatformProps): React.ReactElement {
    return (
        <div className={styles.platformBlock} data-platform-only={parsePlatforms(only).join(' ')}>
            {children}
        </div>
    );
}

export interface PlatformSwitchProps {
    /** `app`: Web, .NET (Avalonia), Android (Compose). `runtime`: Node.js, .NET, JVM (Kotlin). */
    variant?: PlatformSwitchVariant;
}

/** The page's platform selector, sticky below the navbar. The choice is global to the site. */
export function PlatformSwitch({ variant = 'app' }: PlatformSwitchProps): React.ReactElement {
    const [platform, select] = usePlatform();
    const name = useId();
    const labels = PLATFORM_LABELS[variant];
    return (
        <div className={styles.switchBar}>
            <div className={styles.switch} role="radiogroup" aria-labelledby={`${name}-legend`}>
                <span id={`${name}-legend`} className={styles.legend}>
                    {variant === 'runtime' ? 'Runtime' : 'Platform'}
                </span>
                <div className={styles.segments}>
                    {PLATFORMS.map((value) => (
                        <label key={value} className={styles.segment} data-platform-value={value}>
                            <input
                                type="radio"
                                className={styles.input}
                                name={name}
                                value={value}
                                checked={platform === value}
                                onChange={() => select(value)}
                            />
                            <span className={styles.segmentLabel}>{labels[value]}</span>
                        </label>
                    ))}
                </div>
            </div>
        </div>
    );
}

export interface PlatformImageProps {
    /** Used for every platform without its own image. */
    src?: string;
    js?: string;
    net?: string;
    kotlin?: string;
    alt: string;
    /** Selects the default `phone` list: `app` sizes `kotlin` as a phone screenshot, `runtime` none. */
    variant?: PlatformSwitchVariant;
    /** Platforms whose image is a phone screenshot (narrow). */
    phone?: PlatformId[];
}

/** One image per platform, sized as a desktop screenshot (up to 800 px) or a phone screenshot. */
export function PlatformImage({
    src,
    js,
    net,
    kotlin,
    alt,
    variant = 'app',
    phone = variant === 'app' ? ['kotlin'] : [],
}: PlatformImageProps): React.ReactElement {
    const { withBaseUrl } = useBaseUrlUtils();
    const sources: Record<PlatformId, string | undefined> = { js: js ?? src, net: net ?? src, kotlin: kotlin ?? src };
    // Platforms sharing a source and size share one <img>.
    const groups = new Map<string, { source: string; isPhone: boolean; platforms: PlatformId[] }>();
    for (const platform of PLATFORMS) {
        const source = sources[platform];
        if (!source) {
            continue;
        }
        const isPhone = phone.includes(platform);
        const key = `${isPhone}|${source}`;
        const group = groups.get(key) ?? { source, isPhone, platforms: [] };
        group.platforms.push(platform);
        groups.set(key, group);
    }
    return (
        <div className={styles.image}>
            {[...groups.values()].map(({ source, isPhone, platforms }) => (
                <img
                    key={platforms.join(' ')}
                    src={withBaseUrl(source)}
                    alt={alt}
                    loading="lazy"
                    decoding="async"
                    className={clsx(styles.platformBlock, isPhone ? styles.phone : styles.desktop)}
                    data-platform-only={platforms.join(' ')}
                />
            ))}
        </div>
    );
}
