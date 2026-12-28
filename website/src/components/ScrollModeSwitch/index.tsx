'use client';

import React, { useEffect, useState } from "react";
import * as alphaTab from "@coderline/alphatab";
import {
    AlphaTabHost,
    AlphaTabProvider,
    useAlphaTabApi,
} from "@coderline/alphatab-react";
import { useSiteAlphaTabSettings } from "@site/src/alphatab-settings";
import { DemoChoice } from "@site/src/components/DemoChoice";
import { DemoPlayButton } from "@site/src/components/DemoPlayButton";
import styles from "./styles.module.scss";

type BuiltInMode = "Continuous" | "OffScreen" | "Smooth" | "Off";
type Mode = BuiltInMode | "Center bar";

export interface ScrollModeSwitchProps {
    file?: string;
    tex?: string;
    modes?: BuiltInMode[];
    showOffsetSliders?: boolean;
    customHandler?: "center-bar";
    showCode?: boolean;
}

/**
 * Switches between the built-in scroll modes and (optionally) a custom
 * "Center bar" handler. When "Center bar" is active alphaTab keeps
 * `scrollMode = Continuous` so its `onBeatCursorUpdating` dispatch still
 * fires — the guard skips the callback when `scrollMode === Off`.
 */
function ApplyScrollMode({ mode }: { mode: Mode }) {
    const api = useAlphaTabApi();
    useEffect(() => {
        if (!api) { return; }
        if (mode === "Center bar") {
            api.settings.player.scrollMode = alphaTab.ScrollMode.Continuous;
            api.updateSettings();
            const scroller = api.settings.player.scrollElement as HTMLElement | undefined;
            if (!(scroller instanceof HTMLElement)) { return; }
            const centerBar = (
                bounds: alphaTab.rendering.BeatBounds,
                behavior: ScrollBehavior
            ) => {
                const bar = bounds.barBounds.masterBarBounds.realBounds;
                const containerHeight = scroller.clientHeight;
                const maxScroll = Math.max(
                    0,
                    scroller.scrollHeight - containerHeight
                );
                const target = Math.min(
                    maxScroll,
                    Math.max(0, bar.y - (containerHeight - bar.h) / 2)
                );
                scroller.scrollTo({ top: target, behavior });
            };
            api.customScrollHandler = {
                forceScrollTo(currentBeatBounds) {
                    centerBar(currentBeatBounds, "instant" as ScrollBehavior);
                },
                onBeatCursorUpdating(startBeat) {
                    centerBar(startBeat, "smooth");
                },
                [Symbol.dispose]() {},
            };
            return () => {
                api.customScrollHandler = undefined;
            };
        }
        api.customScrollHandler = undefined;
        api.settings.player.scrollMode = alphaTab.ScrollMode[mode];
        api.updateSettings();
    }, [api, mode]);
    return null;
}

function ApplyOffsets({
    offsetX,
    offsetY,
    nativeSmooth,
}: {
    offsetX: number;
    offsetY: number;
    nativeSmooth: boolean;
}) {
    const api = useAlphaTabApi();
    useEffect(() => {
        if (!api) { return; }
        api.settings.player.scrollOffsetX = offsetX;
        api.settings.player.scrollOffsetY = offsetY;
        api.updateSettings();
    }, [api, offsetX, offsetY]);
    useEffect(() => {
        if (!api) { return; }
        api.settings.player.nativeBrowserSmoothScroll = nativeSmooth;
        api.updateSettings();
    }, [api, nativeSmooth]);
    return null;
}

const SMOOTH_SCROLLING = [
    ["native", "Native smooth"],
    ["alphaTab", "alphaTab timed"],
] as const;

interface InnerProps {
    modes: BuiltInMode[];
    showOffsetSliders: boolean;
    customHandler?: "center-bar";
}

const Inner: React.FC<InnerProps> = ({ modes, showOffsetSliders, customHandler }) => {
    const api = useAlphaTabApi();

    const allModes: Mode[] =
        customHandler === "center-bar" ? [...modes, "Center bar"] : modes;
    const initialMode: Mode = showOffsetSliders ? "Continuous" : allModes[0];
    const [mode, setMode] = useState<Mode>(initialMode);
    const [offsetX, setOffsetX] = useState(0);
    const [offsetY, setOffsetY] = useState(-40);
    const [nativeSmooth, setNativeSmooth] = useState(true);

    return (
        <div>
            <div className="demo-controls">
                <DemoPlayButton />
                <button
                    className="button button--secondary"
                    onClick={() => api?.scrollToCursor()}
                >
                    Scroll to cursor
                </button>
                <DemoChoice
                    label="Scroll mode"
                    options={allModes.map((m) => [m, m] as const)}
                    value={mode}
                    onChange={setMode}
                />
            </div>
            {showOffsetSliders && (
                <div className="demo-controls">
                    <label>
                        scrollOffsetX
                        <input
                            type="range"
                            min={-200}
                            max={200}
                            value={offsetX}
                            onChange={(e) => setOffsetX(parseInt(e.target.value, 10))}
                        />
                        <span className="demo-value">{offsetX}</span>
                    </label>
                    <label>
                        scrollOffsetY
                        <input
                            type="range"
                            min={-200}
                            max={200}
                            value={offsetY}
                            onChange={(e) => setOffsetY(parseInt(e.target.value, 10))}
                        />
                        <span className="demo-value">{offsetY}</span>
                    </label>
                    <DemoChoice
                        label="Animation"
                        options={SMOOTH_SCROLLING}
                        value={nativeSmooth ? "native" : "alphaTab"}
                        onChange={(v) => setNativeSmooth(v === "native")}
                    />
                </div>
            )}
            <ApplyScrollMode mode={mode} />
            {showOffsetSliders && (
                <ApplyOffsets
                    offsetX={offsetX}
                    offsetY={offsetY}
                    nativeSmooth={nativeSmooth}
                />
            )}
            <AlphaTabHost className={styles.scroller} />
        </div>
    );
};

export const ScrollModeSwitch: React.FC<ScrollModeSwitchProps> = ({
    file,
    tex,
    modes = ["Continuous", "OffScreen", "Smooth", "Off"],
    showOffsetSliders = false,
    customHandler,
}) => {
    const settings: alphaTab.json.SettingsJson = {
        player: {
            scrollMode: "Continuous",
            scrollOffsetY: -40,
        },
    };
    const site = useSiteAlphaTabSettings({ player: true, settings });

    return (
        <AlphaTabProvider
            file={file}
            tex={tex}
            configureSettings={site.configureSettings}
            settings={site.settings}
        >
            <Inner
                modes={modes}
                showOffsetSliders={showOffsetSliders}
                customHandler={customHandler}
            />
        </AlphaTabProvider>
    );
};
