/**
 * An audio output device a synth output can play to. Field names match
 * alphaTab's `ISynthOutputDevice`, so records pass through an adapter as they are.
 *
 * @record
 * @internal
 */
export interface SynthOutputDevice {
    /** Platform id of the device (web: `MediaDeviceInfo.deviceId`). */
    deviceId: string;
    /** Human-readable name; can be empty where the platform hides labels (web: without a media permission). */
    label: string;
    /** Whether this is the system default output. */
    isDefault: boolean;
}

/**
 * Output-device selection of a synth output (alphaTab `ISynthOutput`
 * device members). Implemented by outputs that can route to a chosen device
 * (`WebAudioOutput`); outputs without device choice do not implement it.
 *
 * @internal
 */
export interface ISynthOutputDevices {
    /**
     * Lists the output devices; empty where the platform cannot select devices.
     * @async
     */
    enumerateOutputDevices(): Promise<SynthOutputDevice[]>;

    /**
     * Routes the output to `device`, or to the system default for `null`.
     * No-op where the platform cannot select devices.
     * @async
     */
    setOutputDevice(device: SynthOutputDevice | null): Promise<void>;

    /**
     * The selected device, or `null` for the system default or where the
     * platform cannot select devices.
     * @async
     */
    getOutputDevice(): Promise<SynthOutputDevice | null>;
}
