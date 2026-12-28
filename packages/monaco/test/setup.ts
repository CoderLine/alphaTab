// jsdom has no matchMedia, which Monaco's theme service queries for the colour scheme.
window.matchMedia ??= (query: string) =>
    ({
        matches: false,
        media: query,
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent: () => false
    }) as MediaQueryList;
