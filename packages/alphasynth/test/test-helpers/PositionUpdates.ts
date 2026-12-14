import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';

/**
 * Flattened view of an `alphasynth.positionUpdate` message.
 * @internal
 * @record
 */
export interface PositionUpdateView {
    currentTick: number;
    currentTime: number;
    endTick: number;
    endTime: number;
    isSeek: boolean;
    originalTempo: number;
    modifiedTempo: number;
}

/**
 * Extracts typed `alphasynth.positionUpdate` views from a recorded message list.
 * @internal
 */
export class PositionUpdates {
    public static collect(messages: Array<AlphaSynthWorkerMessage>): Array<PositionUpdateView> {
        const result: Array<PositionUpdateView> = [];
        for (const m of messages) {
            if (m.cmd === 'alphasynth.positionUpdate') {
                const view: PositionUpdateView = {
                    currentTick: m.currentTick,
                    currentTime: m.currentTime,
                    endTick: m.endTick,
                    endTime: m.endTime,
                    isSeek: m.isSeek,
                    originalTempo: m.originalTempo,
                    modifiedTempo: m.modifiedTempo
                };
                result.push(view);
            }
        }
        return result;
    }
}
