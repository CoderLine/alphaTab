import type { Score } from '@coderline/alphatab/model/Score';

/**
 * The kinds of {@link AlphaTabSource}.
 * @since 1.10.0
 * @public
 */
export enum AlphaTabSourceKind {
    /**
     * A file behind a URL, read and parsed by the platform: {@link AlphaTabSource.url}.
     */
    Url = 0,
    /**
     * A file in the assets of the app, resolved by the platform: {@link AlphaTabSource.asset}.
     */
    Asset = 1,
    /**
     * The content of a file: {@link AlphaTabSource.bytes}.
     */
    Bytes = 2,
    /**
     * A score loaded or built by the app: {@link AlphaTabSource.score}.
     */
    Score = 3,
    /**
     * A score written in alphaTex: {@link AlphaTabSource.tex}.
     */
    Tex = 4,
    /**
     * A value only the platform understands: {@link AlphaTabSource.platform}.
     */
    Platform = 5
}

/**
 * The score a control displays. Sources are compared by value ({@link isSameAs}): passing an equal source again
 * does not load the score again.
 * @remarks
 * The source of the .NET controls (WPF, WinForms, Avalonia, MAUI) and the Android controls (View and Compose). Every
 * API object, also on the web, loads a source passed to `load` the same way.
 * @since 1.10.0
 * @partial
 * @public
 */
export class AlphaTabSource {
    private readonly _kind: AlphaTabSourceKind;
    private readonly _value: unknown;

    private constructor(kind: AlphaTabSourceKind, value: unknown) {
        this._kind = kind;
        this._value = value;
    }

    /**
     * The kind of this source, which decides the type of {@link value}.
     */
    public get kind(): AlphaTabSourceKind {
        return this._kind;
    }

    /**
     * The value of this source: the URL or the asset path (string), the file content (`Uint8Array`), the score,
     * the alphaTex (string), or the platform value.
     */
    public get value(): unknown {
        return this._value;
    }

    /**
     * A file behind a URL, read and parsed asynchronously. Which schemes are supported depends on the platform.
     * @param url The URL of the file.
     */
    public static url(url: string): AlphaTabSource {
        return new AlphaTabSource(AlphaTabSourceKind.Url, url);
    }

    /**
     * A file in the assets of the app, resolved by the platform and read and parsed asynchronously: on Android an
     * asset of the app, on .NET a file or resource of the app (WPF: an application resource, else a file relative to the
     * app directory; WinForms: a file relative to the app directory; Avalonia: an `AvaloniaResource`; MAUI: a file of
     * the app package), on the web a URL relative to the page.
     * @param path The path of the asset.
     */
    public static asset(path: string): AlphaTabSource {
        return new AlphaTabSource(AlphaTabSourceKind.Asset, path);
    }

    /**
     * The content of a file in any format alphaTab reads (Guitar Pro, MusicXML, Capella, …), parsed synchronously.
     * Two sources are equal when their bytes are equal; the data must not change afterwards.
     * @param data The content of the file.
     */
    public static bytes(data: Uint8Array): AlphaTabSource {
        return new AlphaTabSource(AlphaTabSourceKind.Bytes, data);
    }

    /**
     * A score already loaded or built by the app, compared by identity.
     * @param score The score.
     */
    public static score(score: Score): AlphaTabSource {
        return new AlphaTabSource(AlphaTabSourceKind.Score, score);
    }

    /**
     * A score written in alphaTex, parsed synchronously.
     * @param tex The alphaTex code.
     */
    public static tex(tex: string): AlphaTabSource {
        return new AlphaTabSource(AlphaTabSourceKind.Tex, tex);
    }

    /**
     * A value the load of the platform accepts, compared by identity, e.g. a stream or a platform URI type.
     * @param value The value passed to the platform.
     */
    public static platform(value: unknown): AlphaTabSource {
        return new AlphaTabSource(AlphaTabSourceKind.Platform, value);
    }

    /**
     * Whether this source and `other` describe the same score: the same kind and an equal value. Bytes compare by
     * content, scores and platform values by identity, the others as strings.
     * @param other The source to compare with.
     */
    public isSameAs(other: AlphaTabSource | null): boolean {
        if (!other || other.kind !== this.kind) {
            return false;
        }
        switch (this.kind) {
            case AlphaTabSourceKind.Url:
            case AlphaTabSourceKind.Asset:
            case AlphaTabSourceKind.Tex:
                return (this.value as string) === (other.value as string);
            case AlphaTabSourceKind.Bytes:
                return AlphaTabSource._sameBytes(this.value as Uint8Array, other.value as Uint8Array);
            default:
                return this.value === other.value;
        }
    }

    private static _sameBytes(a: Uint8Array, b: Uint8Array): boolean {
        if (a === b) {
            return true;
        }
        if (a.length !== b.length) {
            return false;
        }
        for (let i = 0; i < a.length; i++) {
            if (a[i] !== b[i]) {
                return false;
            }
        }
        return true;
    }

    public toString(): string {
        switch (this.kind) {
            case AlphaTabSourceKind.Url:
                return `url(${this.value as string})`;
            case AlphaTabSourceKind.Asset:
                return `asset(${this.value as string})`;
            case AlphaTabSourceKind.Bytes:
                return `bytes(${(this.value as Uint8Array).length} bytes)`;
            case AlphaTabSourceKind.Score:
                return `score(${(this.value as Score).title})`;
            case AlphaTabSourceKind.Tex:
                return 'tex';
            default:
                return 'platform';
        }
    }
}
