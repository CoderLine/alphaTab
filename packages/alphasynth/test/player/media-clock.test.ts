import { MediaClock, MediaObservation } from '@coderline/alphasynth/player/MediaClock';
import { describe, expect, it } from 'vitest';

/**
 * Feeds a {@link MediaClock} with a synthetic media: its true time at clock moment `t` is
 * `offset + rate * t`. Expected values come from that timing, never from the clock.
 *
 * @internal
 */
class MediaClockTestMedia {
    public readonly clock: MediaClock = new MediaClock();
    public rate: number = 1;
    public offset: number = 0;
    /** Observation kinds, in order. */
    public readonly kinds: Array<MediaObservation> = [];
    /** `|prediction - true media time|` at each observation moment, taken before the observation. */
    public readonly errors: Array<number> = [];

    public truth(moment: number): number {
        return this.offset + this.rate * moment;
    }

    /** Observes the media time `value` at `moment`, recording the prediction error first. */
    public observe(value: number, moment: number): MediaObservation {
        if (this.clock.isMoving(moment)) {
            this.errors.push(Math.abs(this.clock.predict(moment) - this.truth(moment)));
        }
        const kind = this.clock.observe(value, moment);
        this.kinds.push(kind);
        return kind;
    }

    public seeks(): number {
        return this.kinds.filter(
            (k: MediaObservation) => k === MediaObservation.ForwardSeek || k === MediaObservation.BackwardSeek
        ).length;
    }

    public maxError(fromIndex: number): number {
        let max = 0;
        for (let i = fromIndex; i < this.errors.length; i++) {
            max = Math.max(max, this.errors[i]);
        }
        return max;
    }
}

/**
 * Start-ups of an audio element in headless Chromium playing an alphaTab backing track, as the
 * worker received its times (50 ms poll plus `timeupdate`): moments in milliseconds after play or
 * the seek, media times relative to the time at that moment. `truthRate` and `truthOffset` are a
 * least-squares line through the reports 1.0 to 2.9 s after the first one, so the media plays
 * `truthOffset + truthRate * moment` once its output runs.
 *
 * @internal
 */
class MediaClockStartUp {
    public readonly moments: Array<number>;
    public readonly values: Array<number>;
    public readonly truthRate: number;
    public readonly truthOffset: number;

    public constructor(moments: Array<number>, values: Array<number>, truthRate: number, truthOffset: number) {
        this.moments = moments;
        this.values = values;
        this.truthRate = truthRate;
        this.truthOffset = truthOffset;
    }

    /** Play at speed 1 from 0: 17.5 ms in the first 100 ms, then standing still until about 170 ms. */
    public static play(): MediaClockStartUp {
        return new MediaClockStartUp(
            [
                50.9, 100.7, 200.6, 250.7, 260.5, 300.7, 350.7, 400.7, 450.7, 500.6, 523.2, 550.8, 600.6, 650.7, 700.7,
                750.7, 788.6, 800.6, 850.6, 900.7, 950.6, 1000.7, 1050.7, 1060.5, 1100.6, 1150.8, 1200.7, 1250.7
            ],
            [
                7.8, 17.5, 46.9, 84.2, 95.8, 128.2, 182, 235.7, 279.9, 333.6, 357.7, 387.5, 431.5, 485.3, 538.8, 582.9,
                622.7, 636.7, 678.9, 734.3, 788.3, 830.3, 886, 895.7, 928.1, 981.9, 1037.6, 1079.6
            ],
            0.99954,
            -167.35
        );
    }

    /** A loop restart at speed 0.75 (a seek to the loop start): 10.4 ms in the first 140 ms, then running from about 185 ms. */
    public static loopRestart(): MediaClockStartUp {
        return new MediaClockStartUp(
            [
                42.7, 142.6, 196.5, 242.8, 264.3, 296.5, 342.6, 396.5, 442.6, 496.5, 536.8, 596.5, 642.7, 696.5, 742.6,
                796.6, 797.1, 842.7, 896.5, 942.6, 996.5, 1042.6, 1060.9, 1096.5, 1142.7, 1196.5, 1242.6, 1296.4
            ],
            [
                9.8, 10.4, 15.6, 48.2, 63.3, 79.1, 119.1, 164.1, 188.7, 235.1, 268.5, 304.8, 345.1, 382.5, 420.5, 459.4,
                459.7, 490.8, 532.9, 569.5, 606.9, 646.9, 659.7, 680.4, 716.6, 762.8, 787.8, 832.3
            ],
            0.74923,
            -138.42
        );
    }

    /**
     * A seek to 40000 ms during playback at speed 1: 4 ms within 8 ms (a start-up step at half the
     * rate), then 16.5 ms in 200 ms, running from about 150 ms.
     */
    public static seekCreep(): MediaClockStartUp {
        return new MediaClockStartUp(
            [
                7.7, 51.8, 107.5, 151.9, 207.6, 251.8, 253.1, 307.5, 351.9, 407.6, 451.9, 507.6, 518.9, 552, 607.7, 652,
                707.5, 751.8, 787.6, 807.5, 851.9, 907.6, 951.8, 1007.9, 1050.3, 1052, 1107.6, 1151.8, 1207.7, 1251.9
            ],
            [
                4, 5.8, 20.2, 20.5, 53.8, 102, 103.3, 151.7, 199.8, 259.2, 297.6, 359.6, 372.8, 396.1, 457.6, 505.7,
                555.4, 603.5, 641.1, 663, 699.3, 760.7, 797.2, 858.8, 905, 906.7, 954.5, 1002.7, 1052.5, 1100.6
            ],
            0.9985,
            -147.17
        );
    }

    /** A seek to 89571.45 ms during playback at speed 1: 8.5 ms within 16 ms, then 11.5 ms in 100 ms. */
    public static seekCreepLater(): MediaClockStartUp {
        return new MediaClockStartUp(
            [
                16.3, 116.3, 216.3, 261.6, 272.1, 318.2, 371.9, 416.3, 472, 516.3, 532.2, 572.1, 616.3, 671.8, 716.2,
                772, 792.6, 816.3, 872, 916.3, 971.9, 1016.3, 1058.3, 1072.5, 1116.3, 1172.1, 1216.3, 1272.2
            ],
            [
                8.5, 20, 58, 107, 119.5, 157.6, 217.2, 259.1, 313.2, 361.3, 378.9, 411, 459.1, 520.3, 556.8, 616.3,
                638.7, 664.4, 713.9, 762.1, 811.8, 860, 905.7, 919.9, 955.9, 1017.2, 1053.6, 1115
            ],
            1.00094,
            -157.64
        );
    }

    /**
     * A seek to 70000.0227 ms during playback at speed 1, after the media reported 70000.022 at
     * 10.9 ms (its target rounded): 19.4 ms within 38 ms, then standing still until about 155 ms.
     */
    public static seekRounded(): MediaClockStartUp {
        return new MediaClockStartUp(
            [
                38.1, 238.1, 263.7, 282.8, 338.1, 382.9, 438.1, 482.9, 529.5, 538.2, 582.8, 638.2, 682.9, 738.1, 782.8,
                798.1, 838.2, 882.9, 938.3, 982.9, 1038.2, 1060.6, 1082.8, 1138, 1182.8, 1238.2, 1282.9
            ],
            [
                19.4, 78.8, 106.3, 127.4, 174.7, 225.1, 272.7, 321.2, 371.4, 382.2, 418.9, 481.1, 529.6, 576.9, 625.4,
                642.6, 674.8, 723.4, 784.4, 821.2, 880.1, 904.6, 928.8, 978, 1026.5, 1075.9, 1124.3
            ],
            0.9994,
            -156.76
        );
    }

    /**
     * Play after a seek to 89571.45 ms while paused: 1 ms at once, 22.2 ms in the following 44 ms
     * (half the rate over more than one poll interval), then standing still until about 310 ms.
     */
    public static playAfterPausedSeek(): MediaClockStartUp {
        return new MediaClockStartUp(
            [
                5.8, 6, 50.4, 350.5, 399.7, 450.4, 499.7, 530.7, 550.5, 599.7, 650.5, 699.7, 750.6, 791.5, 799.7, 850.4,
                899.6, 950.5, 999.7, 1050.5, 1057.1, 1099.7, 1150.5, 1199.7, 1250.4, 1299.7
            ],
            [
                0.8, 1, 23.2, 45.3, 81.7, 126.7, 179.7, 212, 233.8, 276.9, 331.3, 384.4, 429, 471.7, 481.8, 534, 577,
                631.2, 672.3, 728.3, 734.8, 781, 823.7, 878.1, 920.8, 973.5
            ],
            0.98715,
            -309.72
        );
    }

    public truth(moment: number): number {
        return this.truthOffset + this.truthRate * moment;
    }
}

/**
 * Speed changes of an audio element in headless Chromium playing an alphaTab backing track, as the
 * worker received its times: moments in milliseconds after the speed change, media times relative
 * to the last report before it (at {@link beforeMoment}). The element plays on at its old rate for
 * 150 to 250 ms. `truthRate` and `truthOffset` are a least-squares line through the reports 1.0 to
 * 3.5 s after the change.
 *
 * @internal
 */
class MediaClockSpeedChange {
    public readonly fromSpeed: number;
    public readonly toSpeed: number;
    public readonly beforeMoment: number;
    public readonly moments: Array<number>;
    public readonly values: Array<number>;
    public readonly truthRate: number;
    public readonly truthOffset: number;

    public constructor(
        fromSpeed: number,
        toSpeed: number,
        beforeMoment: number,
        moments: Array<number>,
        values: Array<number>,
        truthRate: number,
        truthOffset: number
    ) {
        this.fromSpeed = fromSpeed;
        this.toSpeed = toSpeed;
        this.beforeMoment = beforeMoment;
        this.moments = moments;
        this.values = values;
        this.truthRate = truthRate;
        this.truthOffset = truthOffset;
    }

    public static slowerToNormal(): MediaClockSpeedChange {
        return new MediaClockSpeedChange(
            0.75,
            1,
            -2.1,
            [
                53.7, 97.9, 153.7, 153.8, 198, 253.8, 298, 353.7, 397.9, 414.9, 453.5, 497.9, 553.7, 597.9, 653.6,
                680.5, 697.8, 753.7, 798, 853.6, 897.9, 953.6, 953.6, 997.9, 1053.6, 1097.9, 1153.6, 1197.9, 1213.8,
                1253.5, 1298, 1353.6, 1398, 1453.8, 1477.6, 1498, 1553.7, 1597.8, 1653.6, 1697.9, 1743, 1753.5, 1797.9,
                1853.6, 1897.9, 1953.6, 1997.9
            ],
            [
                51.4, 81.2, 125.4, 125.9, 154.4, 215.9, 263.9, 311.8, 359.6, 378.6, 409.4, 457.6, 519, 555.3, 614.9,
                645.6, 663, 712.7, 760.6, 810.4, 858.5, 918, 918.2, 956.4, 1015.8, 1064, 1114, 1162.1, 1179.8, 1212,
                1260.2, 1319.6, 1356.1, 1417.3, 1443, 1453.8, 1515.1, 1563.2, 1611, 1659.1, 1708.1, 1720.5, 1756.9,
                1818.2, 1854.7, 1914.3, 1962.4
            ],
            0.99798,
            -34.47
        );
    }

    public static normalToSlower(): MediaClockSpeedChange {
        return new MediaClockSpeedChange(
            1,
            0.75,
            -1.1,
            [
                42.9, 54.6, 98.9, 154.6, 199, 254.6, 298.9, 306.8, 354.6, 398.9, 454.6, 498.9, 554.5, 574.8, 598.9,
                654.6, 698.9, 754.5, 798.9, 837.9, 854.6, 898.9, 954.7, 998.9, 1054.7, 1099, 1103.5, 1154.7, 1199,
                1254.7, 1299, 1354.6, 1374.7, 1398.9, 1454.6, 1498.9, 1554.7, 1598.9, 1634.8, 1654.5, 1698.9, 1754.7,
                1798.9, 1854.7, 1899, 1900.4, 1954.6, 1998.9
            ],
            [
                30.9, 46.8, 94.7, 146.5, 165, 211.3, 235.9, 240.6, 282, 321, 358.8, 390.9, 429.8, 444.6, 467.7, 508.2,
                539.2, 585.7, 617.1, 644.2, 655.8, 694.5, 726.9, 765.5, 811.9, 834.4, 837.8, 880.2, 917.1, 951.7, 990.4,
                1029.2, 1043.2, 1065.8, 1099, 1137.9, 1183, 1216.4, 1241.2, 1255.1, 1293.9, 1330.7, 1363.9, 1411.2,
                1434.9, 1440.4, 1481.1, 1512.3
            ],
            0.75055,
            13.69
        );
    }

    public static normalToFaster(): MediaClockSpeedChange {
        return new MediaClockSpeedChange(
            1,
            1.5,
            -1.6,
            [
                53.8, 94.1, 98.4, 153.7, 198.4, 253.6, 298.4, 353.6, 357.4, 398.5, 453.7, 498.4, 553.8, 598.5, 623.1,
                653.8, 698.3, 753.8, 798.4, 853.7, 893.7, 898.3, 953.6, 998.4, 1053.7, 1098.4, 1153.8, 1154.3, 1198.5,
                1253.8, 1298.5, 1353.7, 1398.4, 1419.9, 1453.6, 1498.3, 1553.6, 1598.4, 1653.7, 1685.5, 1698.3, 1753.7,
                1798.5, 1853.7, 1899, 1953.6, 1953.8, 1998.3
            ],
            [
                53.4, 95.6, 102.5, 158.4, 194.9, 280.7, 352, 428.9, 434.5, 506.4, 574.9, 644.7, 739.5, 788.1, 832.2,
                878.9, 941.6, 1035.6, 1098.6, 1177.6, 1228.5, 1235.6, 1327.6, 1393.2, 1485.8, 1531.1, 1624.6, 1625.3,
                1705.4, 1766.6, 1847.4, 1924.3, 1991, 2030.9, 2087.2, 2138.3, 2229.1, 2297.5, 2376, 2420.7, 2455.2,
                2523.5, 2594.3, 2685, 2736.6, 2826.8, 2827, 2906.3
            ],
            1.50235,
            -106.63
        );
    }

    public truth(moment: number): number {
        return this.truthOffset + this.truthRate * moment;
    }
}

describe('MediaClockTests', () => {
    function regularUpdates(interval: number): MediaClockTestMedia {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        for (let t = interval; t <= 20000; t += interval) {
            media.observe(media.truth(t), t);
        }
        return media;
    }

    it('regular-updates-are-syncs-with-exact-prediction', () => {
        for (const interval of [50, 100, 250, 500]) {
            const media = regularUpdates(interval);
            expect(media.seeks()).toBe(0);
            expect(media.kinds.every((k: MediaObservation) => k === MediaObservation.Sync)).toBe(true);
            expect(media.errors.length).toBe(20000 / interval - 1);
            expect(media.maxError(0)).toBeLessThan(1e-6);
        }
    });

    it('a-50-ms-poll-of-a-250-ms-staircase-is-followed', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        for (let t = 50; t <= 20000; t += 50) {
            const kind = media.observe(Math.floor(t / 250) * 250, t);
            expect(kind).toBe(t % 250 === 0 ? MediaObservation.Sync : MediaObservation.Unchanged);
        }
        expect(media.seeks()).toBe(0);
        // the time changes every 250 ms: the predictions at those moments are exact
        expect(media.maxError(0)).toBeLessThan(1e-6);
        expect(media.clock.intervalMs).toBe(250);
    });

    it('updates-delayed-by-up-to-30-ms-are-syncs', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        const delays = [0, 30, 12, 25, 3, 18, 29, 7, 21, 14];
        let n = 0;
        for (let t = 50; t <= 20000; t += 50) {
            // the value read at `t` arrives `delay` ms later, stale by that much
            const delay = delays[n % delays.length];
            media.observe(media.truth(t), t + delay);
            n++;
        }
        expect(media.seeks()).toBe(0);
        // the values lag the media by 15.9 ms on average (30 ms at most): the prediction lags by about as much
        let sum = 0;
        for (let i = 10; i < media.errors.length; i++) {
            sum += media.errors[i];
        }
        const mean = sum / (media.errors.length - 10);
        expect(mean).toBeLessThanOrEqual(15.9 + 2);
        expect(media.maxError(10)).toBeLessThanOrEqual(30 + 5);
        expect(media.clock.rate).toBeCloseTo(1, 2);
    });

    it('late-updates-after-a-stall-of-the-receiver-are-syncs', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 40; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        // the receiving thread is blocked 150 ms, later 400 ms: the media played on meanwhile
        t += 150;
        expect(media.observe(media.truth(t), t)).toBe(MediaObservation.Sync);
        for (let i = 0; i < 40; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        t += 400;
        expect(media.observe(media.truth(t), t)).toBe(MediaObservation.Sync);
        for (let i = 0; i < 10; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        expect(media.seeks()).toBe(0);
        expect(Math.abs(media.clock.predict(t + 20) - media.truth(t + 20))).toBeLessThan(1e-6);
    });

    it('media-seeks-are-detected-at-the-first-update', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 40; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        const lineBefore = media.clock.lineId;
        // the media jumps 3 s ahead on its own
        media.offset = 3000;
        t += 50;
        expect(media.observe(media.truth(t), t)).toBe(MediaObservation.ForwardSeek);
        expect(media.clock.lineId).toBe(lineBefore + 1);
        t += 50;
        expect(media.observe(media.truth(t), t)).toBe(MediaObservation.Sync);
        // and 5 s back
        media.offset = -2000;
        t += 50;
        expect(media.observe(media.truth(t), t)).toBe(MediaObservation.BackwardSeek);
        expect(media.clock.lineId).toBe(lineBefore + 2);
        for (let i = 0; i < 10; i++) {
            t += 50;
            expect(media.observe(media.truth(t), t)).toBe(MediaObservation.Sync);
        }
        expect(Math.abs(media.clock.predict(t + 30) - media.truth(t + 30))).toBeLessThan(1e-6);
    });

    it('a-stalled-media-stops-after-twice-the-update-interval', () => {
        for (const interval of [50, 200]) {
            const media = new MediaClockTestMedia();
            media.clock.play(0);
            let t = 0;
            for (let i = 0; i < 20; i++) {
                t += interval;
                media.observe(media.truth(t), t);
            }
            // the media stands still (buffering): polled values do not change
            const horizon = Math.max(250, 2 * interval);
            const stalled = media.truth(t);
            const lastChange = t;
            for (let p = lastChange + 10; p <= lastChange + horizon; p += 10) {
                media.observe(stalled, p);
                expect(media.clock.isMoving(p)).toBe(true);
            }
            expect(media.clock.isMoving(lastChange + horizon + 1)).toBe(false);
            expect(media.clock.horizonMs).toBe(horizon);
        }
    });

    it('the-horizon-follows-the-median-of-the-last-eight-intervals', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 8; i++) {
            t += 200;
            media.observe(media.truth(t), t);
        }
        // three short intervals do not move the median of the last eight (five of 200, three of 50)
        for (let i = 0; i < 3; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        expect(media.clock.horizonMs).toBe(400);
        // five more: the median is now 50, the horizon its lower bound
        for (let i = 0; i < 5; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        expect(media.clock.horizonMs).toBe(250);
    });

    it('a-media-at-rate-1-under-requested-speed-2-is-followed', () => {
        const media = new MediaClockTestMedia();
        media.clock.setSpeed(2, 0);
        media.clock.play(0);
        for (let t = 50; t <= 10000; t += 50) {
            media.observe(media.truth(t), t);
        }
        expect(media.seeks()).toBe(0);
        expect(media.clock.rate).toBeCloseTo(1, 6);
        expect(Math.abs(media.clock.predict(10040) - 10040)).toBeLessThan(1e-6);
    });

    it('the-measured-rate-survives-a-seek-and-restarts-at-a-speed-change', () => {
        const media = new MediaClockTestMedia();
        media.rate = 0.8;
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 60; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        expect(media.clock.rate).toBeCloseTo(0.8, 6);
        media.offset = 5000;
        t += 50;
        expect(media.observe(media.truth(t), t)).toBe(MediaObservation.ForwardSeek);
        expect(media.clock.rate).toBeCloseTo(0.8, 6);
        t += 50;
        media.observe(media.truth(t), t);
        expect(Math.abs(media.clock.predict(t + 40) - media.truth(t + 40))).toBeLessThan(1e-6);

        const line = media.clock.lineId;
        media.clock.setSpeed(1.5, t);
        expect(media.clock.rate).toBe(1.5);
        expect(media.clock.lineId).toBe(line + 1);
    });

    it('a-requested-seek-anchors-at-its-target-until-the-media-advances', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 20; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        media.clock.seek(10000, t);
        expect(media.clock.predict(t + 30)).toBe(10000);
        expect(media.clock.isMoving(t + 30)).toBe(false);
        // the media reports the target until it plays from there
        expect(media.clock.observe(10000, t + 20)).toBe(MediaObservation.Unchanged);
        expect(media.clock.observe(10050, t + 50)).toBe(MediaObservation.Sync);
        expect(media.clock.isMoving(t + 60)).toBe(true);
        expect(media.clock.predict(t + 70)).toBeCloseTo(10070, 6);
    });

    it('paused-updates-place-the-media-time', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        for (let t = 50; t <= 1000; t += 50) {
            media.observe(media.truth(t), t);
        }
        media.clock.pause(1000);
        expect(media.clock.isMoving(1010)).toBe(false);
        expect(media.clock.observe(1100, 1500)).toBe(MediaObservation.Sync);
        expect(media.clock.observe(5000, 1600)).toBe(MediaObservation.ForwardSeek);
        expect(media.clock.observe(4000, 1700)).toBe(MediaObservation.BackwardSeek);
        expect(media.clock.predict(2000)).toBe(4000);
        expect(media.clock.isMoving(2000)).toBe(false);
    });

    it('a-media-reporting-right-after-play-and-then-every-500-ms-keeps-moving-between-its-updates', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        // the first report follows play at once, all later ones every 500 ms
        media.observe(media.truth(3), 3);
        let t = 3;
        for (let i = 0; i < 6; i++) {
            t += 500;
            expect(media.observe(media.truth(t), t)).toBe(MediaObservation.Sync);
        }
        // the interval is learned from the updates: the media counts as moving until the next one
        expect(media.clock.horizonMs).toBeCloseTo(1000, 6);
        expect(media.clock.isMoving(t + 450)).toBe(true);
        expect(media.clock.predict(t + 450)).toBeCloseTo(media.truth(t + 450), 6);
        expect(media.seeks()).toBe(0);
    });

    /**
     * Replays a recorded start-up from `start` (media time) at clock moment `at` and checks the
     * line against the media's true progress at every report: the rate, and the prediction 400 ms
     * ahead, as far as the audio follower looks on the web (buffer plus output latency).
     */
    function expectStartUpFollowed(clock: MediaClock, startUp: MediaClockStartUp, start: number, at: number) {
        let moving = 0;
        let maxRateError = 0;
        let maxAheadError = 0;
        for (let i = 0; i < startUp.moments.length; i++) {
            const moment = at + startUp.moments[i];
            expect(clock.observe(start + startUp.values[i], moment)).toBe(MediaObservation.Sync);
            if (clock.isMoving(moment)) {
                moving++;
                maxRateError = Math.max(maxRateError, Math.abs(clock.rate / startUp.truthRate - 1));
                const ahead = clock.predict(moment + 400) - start - startUp.truth(startUp.moments[i] + 400);
                maxAheadError = Math.max(maxAheadError, Math.abs(ahead));
            }
        }
        expect(moving).toBeGreaterThan(startUp.moments.length - 6);
        expect(maxRateError).toBeLessThan(0.04);
        expect(maxAheadError).toBeLessThan(25);
    }

    function playingAtSpeed1(): MediaClock {
        const clock = new MediaClock();
        clock.play(0);
        for (let t = 50; t <= 4000; t += 50) {
            clock.observe(t, t);
        }
        return clock;
    }

    it('a-media-starting-its-output-after-play-is-followed-at-its-rate', () => {
        const clock = new MediaClock();
        clock.play(0);
        expectStartUpFollowed(clock, MediaClockStartUp.play(), 0, 0);
    });

    it('a-media-starting-its-output-after-a-loop-restart-is-followed-at-its-measured-rate', () => {
        const clock = new MediaClock();
        clock.setSpeed(0.75, 0);
        clock.play(0);
        let t = 0;
        for (let i = 0; i < 80; i++) {
            t += 50;
            clock.observe(0.75 * t, t);
        }
        clock.seek(68571.5, t);
        expectStartUpFollowed(clock, MediaClockStartUp.loopRestart(), 68571.5, t);
    });

    it('a-media-creeping-at-half-its-rate-after-a-seek-is-followed-at-its-rate', () => {
        const clock = playingAtSpeed1();
        clock.seek(40000, 4000);
        expectStartUpFollowed(clock, MediaClockStartUp.seekCreep(), 40000, 4000);

        const later = playingAtSpeed1();
        later.seek(89571.45, 4000);
        expectStartUpFollowed(later, MediaClockStartUp.seekCreepLater(), 89571.45, 4000);
    });

    it('a-media-reporting-its-seek-target-rounded-is-followed-at-its-rate', () => {
        const clock = playingAtSpeed1();
        const target = 70000.0227;
        clock.seek(target, 4000);
        expect(clock.observe(70000.022, 4010.9)).toBe(MediaObservation.Unchanged);
        expectStartUpFollowed(clock, MediaClockStartUp.seekRounded(), target, 4000);
    });

    it('a-media-creeping-at-half-its-rate-for-more-than-a-poll-interval-is-followed-at-its-rate', () => {
        const clock = playingAtSpeed1();
        clock.pause(4000);
        clock.seek(89571.45, 4000);
        clock.play(4000);
        expectStartUpFollowed(clock, MediaClockStartUp.playAfterPausedSeek(), 89571.45, 4000);
    });

    it('start-up-progress-at-just-over-half-the-rate-for-a-poll-interval-does-not-move-the-line', () => {
        // the recorded start-up steps reach 0.46 to 0.52 of the rate (see the fixtures above)
        const clock = playingAtSpeed1();
        clock.seek(30000, 4000);
        expect(clock.observe(30028, 4050)).toBe(MediaObservation.Sync);
        expect(clock.isMoving(4060)).toBe(false);
        expect(clock.predict(4100)).toBe(30028);
        // then it plays at its rate
        expect(clock.observe(30078, 4100)).toBe(MediaObservation.Sync);
        expect(clock.isMoving(4110)).toBe(true);
        expect(clock.predict(4150)).toBeCloseTo(30128, 6);
    });

    it('a-media-reporting-at-once-after-play-or-a-seek-moves-the-line', () => {
        // a host reporting its time in the same instant as play, and a media reporting 5 ms after a seek
        const clock = new MediaClock();
        clock.play(0);
        expect(clock.observe(10, 0)).toBe(MediaObservation.Sync);
        expect(clock.isMoving(20)).toBe(true);
        expect(clock.predict(20)).toBeCloseTo(30, 6);
        clock.seek(30000, 1000);
        expect(clock.observe(30005, 1005)).toBe(MediaObservation.Sync);
        expect(clock.isMoving(1010)).toBe(true);
        expect(clock.predict(1050)).toBeCloseTo(30050, 6);
    });

    /**
     * Replays a recorded speed change after steady playback at the old speed and checks the line
     * against the media's true progress from 300 ms on, once the media plays at its new rate.
     * Returns the number of lines started after the line of the speed change.
     */
    function expectSpeedChangeFollowed(change: MediaClockSpeedChange): number {
        const clock = new MediaClock();
        const start = change.beforeMoment - 10000;
        clock.setSpeed(change.fromSpeed, start - 50);
        clock.play(start - 50);
        for (let t = start; t <= change.beforeMoment + 1e-9; t += 50) {
            clock.observe(change.fromSpeed * (t - change.beforeMoment), t);
        }
        const line = clock.lineId;
        clock.setSpeed(change.toSpeed, 0);
        expect(clock.lineId).toBe(line + 1);
        let maxRateError = 0;
        let maxAheadError = 0;
        for (let i = 0; i < change.moments.length; i++) {
            const moment = change.moments[i];
            expect(clock.observe(change.values[i], moment)).toBe(MediaObservation.Sync);
            expect(clock.isMoving(moment)).toBe(true);
            if (moment >= 300) {
                maxRateError = Math.max(maxRateError, Math.abs(clock.rate / change.truthRate - 1));
                const ahead = clock.predict(moment + 400) - change.truth(moment + 400);
                maxAheadError = Math.max(maxAheadError, Math.abs(ahead));
            }
        }
        expect(maxRateError).toBeLessThan(0.04);
        expect(maxAheadError).toBeLessThan(25);
        return clock.lineId - line - 1;
    }

    it('a-media-playing-on-at-its-old-rate-after-a-speed-change-is-followed-at-its-new-rate', () => {
        expectSpeedChangeFollowed(MediaClockSpeedChange.slowerToNormal());
        expectSpeedChangeFollowed(MediaClockSpeedChange.normalToSlower());
        expectSpeedChangeFollowed(MediaClockSpeedChange.normalToFaster());
    });

    it('a-media-settling-away-from-the-line-of-its-speed-change-starts-a-new-line', () => {
        // 0.75 to 1: about 150 ms at the old rate leave the media some 40 ms behind the line of the change
        expect(expectSpeedChangeFollowed(MediaClockSpeedChange.slowerToNormal())).toBe(1);

        // a media changing its rate at once keeps the line of the change
        const media = new MediaClockTestMedia();
        media.rate = 0.75;
        media.clock.setSpeed(0.75, 0);
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 40; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        media.offset = media.truth(t) - t;
        media.rate = 1;
        media.clock.setSpeed(1, t);
        const line = media.clock.lineId;
        for (let i = 0; i < 40; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        expect(media.clock.lineId).toBe(line);
        expect(media.maxError(0)).toBeLessThan(1e-6);
    });

    it('a-media-ignoring-a-speed-change-is-followed-at-its-rate', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 40; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        media.clock.setSpeed(2, t);
        for (let i = 0; i < 10; i++) {
            t += 50;
            expect(media.observe(media.truth(t), t)).toBe(MediaObservation.Sync);
        }
        // the window restarts after the settling, its rate is measured once it spans 250 ms
        expect(media.clock.rate).toBeCloseTo(1, 6);
        expect(Math.abs(media.clock.predict(t + 40) - media.truth(t + 40))).toBeLessThan(1e-6);
    });

    it('the-start-up-ends-for-a-media-slower-than-half-the-requested-speed', () => {
        const media = new MediaClockTestMedia();
        media.rate = 0.4;
        media.clock.setSpeed(1, 0);
        media.clock.play(0);
        let t = 0;
        let movingAt = -1;
        for (let i = 0; i < 200; i++) {
            t += 50;
            media.observe(media.truth(t), t);
            if (movingAt < 0 && media.clock.isMoving(t)) {
                movingAt = t;
            }
        }
        // moving once it advanced 250 ms: after 625 ms at rate 0.4
        expect(movingAt).toBe(650);
        expect(media.seeks()).toBe(0);
        expect(media.clock.rate).toBeCloseTo(0.4, 6);
        expect(Math.abs(media.clock.predict(t + 40) - media.truth(t + 40))).toBeLessThan(1e-6);
    });

    it('a-stall-ends-when-the-media-advances-at-its-rate-again', () => {
        const media = new MediaClockTestMedia();
        media.clock.play(0);
        let t = 0;
        for (let i = 0; i < 40; i++) {
            t += 50;
            media.observe(media.truth(t), t);
        }
        // buffering: the media stands still 400 ms, then reports 5 ms of progress before it plays on
        media.offset = -400;
        const resumed = t + 450;
        media.observe(t + 5, resumed);
        expect(media.clock.isMoving(resumed + 10)).toBe(false);
        media.offset = t + 5 - resumed;
        media.observe(media.truth(resumed + 50), resumed + 50);
        expect(media.clock.isMoving(resumed + 60)).toBe(true);
        expect(media.clock.predict(resumed + 90)).toBeCloseTo(media.truth(resumed + 90), 6);
        expect(media.seeks()).toBe(0);
    });
});
