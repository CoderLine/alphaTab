# alphaSynth 2 — Architecture & Technical Specification

This document describes the synthesizer's design, subsystem responsibilities, data flow, and key implementation decisions. For raw SF2 spec data (generator tables, modulator defaults, binary layouts, formulas) see [docs/reference/](reference/).

---

## Package Structure

alphaSynth is alphaTab's internal synthesizer engine: a single private npm workspace package, `@coderline/alphasynth`, that is never published and has no public API. alphaTab exposes playback only through its own `IAlphaSynth`/`AlphaSynth`. Every engine type is tagged `@internal`, there are no barrel files, and every consumer (alphaTab, `packages/alphasynth-bench`) imports each type from its defining module (`@coderline/alphasynth/player/SynthPlayer`). The package is organized into feature subfolders that mirror the original three-package layout:

| Subfolder | Path | Transpiled | Responsibility |
|-----------|------|-----------|----------------|
| `core` | `packages/alphasynth/src/core/` | Yes | Synthesizer engine: SF2 parsing, DSP pipeline, effects, voice pool |
| `player` | `packages/alphasynth/src/player/` | Yes | MIDI parsing/sequencing, audio-sink interface, worker handler, playback controller |
| `webaudio` | `packages/alphasynth/src/webaudio/` | No | Web Audio integration: chunk transport (sink/consumer), worker host, AudioWorklet processor, ScriptProcessor fallback, AudioContext facade |
| native hosts | `packages/csharp/src/AlphaTab*/AlphaSynth/Platform/`, `packages/kotlin/src/core/src/{main,test}/java/alphaTab/alphaSynth/`, `packages/kotlin/src/android/src/main/java/alphaTab/alphaSynth/platform/android/` | No (hand-written C#/Kotlin) | Thread host for `SynthWorkerHandler`, main-side `ISynthOutput`, SPSC-ring `ISynthAudioSink`, device adapters (NAudio, Android `AudioTrack`), headless output; compiled and tested with the transpiled output by `npm run build` / `npm run test` in `packages/csharp` and `packages/kotlin` |

Top-level entries (in `packages/alphasynth/src/`):

- `alphaSynth.worker.ts` — standalone Web Worker entry with SF3 support: `SynthWorkerHost.install(self, new VorbisDecoder())` (NOT transpiled)
- `alphaSynth.worker.sf2.ts` — SF2-only worker entry (`install(self)`, no decoder bundled; ~8 KiB gz smaller); loading an SF3 bank answers `soundFontLoadFailed`
- `alphaSynth.worklet.ts` — standalone AudioWorklet entry: `SynthProcessor.register('alphasynth-processor')` (NOT transpiled)

Hosts with their own worker/worklet scripts (alphaTab) call `SynthWorkerHost.install(scope, decoder)` (pass `new VorbisDecoder()` for SF3 support, nothing or `null` for SF2-only) and `SynthProcessor.register(name)` themselves; nothing is loaded from a fixed URL.

**Dependency graph:** `core ← player ← webaudio` inside the package; alphaTab and `packages/alphasynth-bench` import from all three by deep path.

### Player Architecture

The player package provides the platform-independent playback layer. All classes are transpilable to C#/Kotlin; it contains no web transport types (no `SharedArrayBuffer`, `Atomics` or `MessagePort`).

**One composition for every mode.** Every player is the same composition: a `SynthPlayer` connected to a `TimelinePlayerOutput` in the calling thread, which holds the `PlaybackTimeline`, the timeline's clock input, an optional renderer (a `SynthWorkerHandler` on the synthesis thread) and, in the media modes, the media. The timeline alone reports positions, `midiEventsPlayed`, state, the end of playback, range changes, song loads and seeks; the renderer renders and reports which audio the output has played. A player has a media or not (fixed at construction, `hasMedia`); two runtime switches, whether the synthesizer plays the song (`setSynthesizerEnabled`) and whether the media is attached (`setMediaAttached`), decide with the media's presence and the renderer's sound fonts what moves the timeline (see *Timeline and Clock Inputs → The host and its renderer*).

```
Calling thread (page / UI thread)                                       Synthesis thread
┌─────────────┐  commands  ┌───────────────────────────────────────┐  transport,   ┌────────────────────┐
│ SynthPlayer  │──────────▶│ TimelinePlayerOutput (work queue)      │  song, mixer  │ SynthWorkerHandler  │
│  mirrors,    │           │  PlaybackTimeline ◀── clock input:     │─────────────▶│ (renderer)          │
│  events      │◀──────────│   PlayedFramesClockInput (played)      │◀─────────────│  Synthesizer, sink  │
└─────────────┘  reports   │   MediaClockInput (media times)        │  played,     └────────────────────┘
                           └───────────────────────────────────────┘  bank replies
```

alphaTab's `PlayerMode` values are presets of the switches; `AlphaTabApiBase` applies a preset at each change of the resolved mode, and `isSynthesizerEnabled`/`isMediaEnabled` change them at runtime, keeping position and play state. A mode change between the two values of one media kind keeps the player and applies the preset to it.

| Player | Media | Synthesizer (preset) | Renderer exists |
|--------|-------|----------------------|-----------------|
| alphaTab `EnabledSynthesizer` (`SynthPlayerFactory.createPlayer`) | none | on | from construction |
| alphaTab `EnabledBackingTrack`, `EnabledExternalMedia` (`createExternalPlayer`) | backing track, external media; attached | off | from the first one-shot until released, or from the first sound font once the synthesizer is enabled |
| alphaTab `EnabledBackingTrackWithSynthesizer`, `EnabledExternalMediaWithSynthesizer` (`createExternalPlayer`) | backing track, external media; attached | on | from the first sound font |
| alphaTab's deprecated `AlphaSynth` | none | on; the in-process renderer on the caller's `ISynthOutput` | from construction; no platform clock |
| alphaSynth web `AudioEngine` | none | on | from construction |

What moves the timeline follows from the facts, in this order: a present, attached media (its times); an attached media with the synthesizer off (its times, also while none is present); the synthesizer with a sound font (its played frames, on its own transport along the sync points); the platform clock (silent playback). Sync points apply in every case.

Because the timeline runs in the calling thread, `stateChanged` and the `positionUpdate` of a seek reach the player before `play()`, `pause()`, `stop()`, `seek()` or `seekTime()` returns, in every mode. A call made from inside a handler of such an event is queued on the host's work queue and runs after the handler, not recursively.

**Key classes:**

- **`SynthPlayer`** — Main-thread player. Mirrors the state its output reports for immediate getters, sends tick-based method calls (`seek(tick)`, `playbackRange`, `isLooping`) and `seekTime(ms)` (listened milliseconds, converted by the timeline through the main tempo map at the playback speed) to its output, and re-emits the output's messages through public typed event emitters (`ready`, `bankLoaded`, `bankInfo`, `midiLoaded`, `soundFontCountChanged`, `soundFontLoadFailed`, `midiLoadFailed`, `positionChanged`, `stateChanged`, `playbackEnded`, `countInFinished`, `midiEventsPlayed`, `playbackRangeChanged`). `midiLoaded` carries `loadedMidiInfo` (a `PlaybackPosition` at 0 with end tick, end time and start tempo, alphaTab's `loadedMidiInfo`); `tickPosition`/`timePosition` read the position mirror, which `seek`/`seekTime` update at once. Each event is an `IEventEmitter` / `IEventEmitterOfT<T>` — hosts subscribe via `.on(handler)` (returns a disposer) and receive fan-out delivery to many listeners. Lifecycle events (`ready`, `bankLoaded`, `midiLoaded`, `stateChanged`, `playbackRangeChanged` while a range is set) replay their cached state on late subscribe via `fireOnRegister`. Commands issued before `connect()` are queued and delivered in order on connect, and the output may still be starting when connected (`WebAudioOutput` keeps messages until `init()` created the worker, so `AudioEngine` connects in its constructor); `play()` always forwards and returns a mirror-based prediction of the timeline's guard, evaluated before the message is sent (a synchronous transport that answers inside `sendMessage` does not change the result) (`false` without a loaded or loading MIDI, or while playing). Exposes `PlaybackPosition` (tick + time) and `PlaybackRange` (startTick/endTick) types. Exposes the raw load-state surface (`isReady`, `isMidiLoaded`, `numberOfSoundFontsLoaded` — playback with zero soundfonts is valid, useful for silent external-clock sync). Exposes playback-state surface (`state: PlayerState`, with the `stateChanged` event's `PlayerStateChangedEventArgs.stopped` flag distinguishing a stop or natural end from a pause). `state`, `stateChanged` and `positionChanged` describe the song only: one-shots (`playOneShot`, see *One-Shot Sounds*) never change them. Transposition has alphaTab's two key-shift layers: `applyTranspositionPitches(Map)` (song) and `setChannelTranspositionPitch(channel, semitones)` (live, ignored on channel 9 of every port); see *Transposition*. Also exposes the external-clock API: `updateExternalTime`, `setBackingTrackDuration`, `updateSyncPoints`, `externalSeekRequested` (received and answered by the `PlaybackTimeline`, see *Timeline and Clock Inputs* below; with a media as clock its `positionUpdate` ticks are whole ticks, floored). `PlaybackPosition` / `positionUpdate` carry `originalTempo` (MIDI tempo at the tick, BPM) and `modifiedTempo` (the sync-point tempo of a player following a media with anchors, otherwise the MIDI tempo, times the playback speed) for alphaTab's cursor speed. `logLevel` sets `Logger.logLevel` here and in the worker (`alphasynth.setLogLevel`); `Logger`/`ILogger`/`LogLevel` are transpile-clean (no console) and output needs a host-installed `Logger.log` per context (`ConsoleLogger` on the web; the worker host installs it).
- **`ISynthOutput`** — The transport a `SynthPlayer` is connected to: a `TimelinePlayerOutput` for every player. The renderer outputs a host creates implement `ISynthRendererOutput` (`ISynthOutput` plus device selection, `activate` and `destroy`). Web: `WebAudioOutput` (webaudio). C#: `ManagedThreadSynthOutput`; Kotlin: `JavaThreadSynthOutput` (native hosts, see *Native Hosts* below), wrapped by alphaTab's `ManagedSynthPlayerOutput` / `JavaSynthPlayerOutput` with their audio device.
- **`SynthPlayer.destroy()`** sends `alphasynth.destroy` (the timeline stops; the host destroys its renderer, whose handler stops and releases exporters and bank caches) and disconnects from the output; the renderer output releases the thread and device.
- **`TimelinePlayerOutput`** — The host of every player in the calling thread: runs the timeline to completion on an `InProcessWorkQueue`, owns the renderer, routes each message of the player to the timeline, the renderer or both, and forwards the timeline's replies (and, while the synthesizer plays the song, the renderer's export replies) to the player; see *Timeline and Clock Inputs → The host and its renderer*.
- **`SynthWorkerHandler`** — The renderer of a player's timeline on the synthesis thread. Owns `Synthesizer` and `MidiSequencer`; the optional `IOggVorbisDecoder` is a constructor parameter (default `null`). `init(sink, sampleRate, output)` renders into an `ISynthAudioSink`. Maps the frames the output reports as played (`onSamplesPlayed(epoch, totalFrames)` from the host) to song samples and reports them to the timeline (`alphasynth.played`, stamped with the generation of the last `alphasynth.transport` command); it reports no positions, events, ends or song loads. Handles end-of-song via a two-phase pattern: (1) render loop detects end → ramps to silence over 80ms → stops generating; (2) output drains remaining ramp audio → `onSamplesPlayed` detects all frames consumed → reports the end (a loop seam is counted in the next report instead). From a media line on it renders the song following the lines, through a `MediaLineFollower` and the optional `clock` its host sets, and ignores transport commands until `alphasynth.followTransport` returns it to its own transport (see *Timeline and Clock Inputs → Following a media line*).
- **`PlaybackTimeline`** — The song position of every player, in the calling thread: speaks the worker protocol without a synthesizer, holds its own copy of the song, and is moved by one `ITimelineClockInput` at a time (`PlayedFramesClockInput` on the renderer's reports, `MediaClockInput` on a `MediaClock`); see *Timeline and Clock Inputs*.
- **`CountInPlanner`** — The count-in for a song and a start tick (tempo, meter, one bar extended to the beat the song starts on), shared by the renderer, which renders it, and the timeline, which reports its clicks, so both count the same; see *Metronome → Count-In*.
- **`MediaLineFollower`** — Per block of a handler following a media line: when the listener hears the block, where the media line says the media is then, and the tempo, restart or wait that follows from it; see *Timeline and Clock Inputs → Following a media line*.
- **`ISynthAudioSink`** — Destination for rendered PCM, owned by the platform host: `writableFrames`, `write(samples, frames)`, `commit()`, `flush(fadeFrames) → epoch`, and the second input `playOneShot(samples, frames, fadeFrames)` (see *One-Shot Sounds*). The sink bounds the buffered audio (the target fill); the host calls `requestRender()` when space frees and forwards consumer reports to `onSamplesPlayed`. Web: `PortAudioSink`; native hosts: `SynthAudioSink` (C# and Kotlin), an SPSC ring read by the audio callback.
- **`SynthWorkerOutput`** — Callback interface injected by the platform layer to provide message sending and scheduling. Web: `SynthWorkerHost` (`Worker.postMessage` / `queueMicrotask` / a worker-local `MessageChannel` message for `scheduleTimeout`, which is not subject to the 4 ms clamp of chained `setTimeout(0)`). C#: `ManagedThreadSynthWorker`; Kotlin: `JavaThreadSynthWorker` (an event loop on a dedicated thread).

**Render loop.** Each burst renders 64-frame blocks while `sink.writableFrames >= 64`, at most 32 blocks (≈ 3-14 ms CPU) per task so control messages are not held back, then calls `sink.commit()` (a partial chunk is handed over at the end of a burst and before the finish drain) and reschedules itself with `scheduleTimeout` if the sink still has space. After play/seek the sink fills to its target at once; the first chunk leaves after 16 blocks.

**Flush epochs.** Every `sink.flush(fadeFrames)` (seek, stop, play, load, mode switch: 3 ms fade; pause: 80 ms fade) returns a new epoch and zeroes the handler's frame counters. Reports of any other epoch are ignored, so frames counted before a flush can never move the cursor after it. Periodic `played` reports are throttled to one per 50 ms of played output.

**Position segments.** Within one epoch, output frames map to song samples piecewise: `songSample = _seekSample + (frames - _baselineFramesPlayed) * speed` for the current segment. Transitions that keep the buffered audio (loop wrap, count-in → song) queue a segment `(startFrame, songSample, kind)` in pre-allocated typed arrays (8 slots); it becomes current when the output reports `startFrame`. Until then the buffered tail is reported as what it is (the range end before a wrap; nothing while count-in audio plays). Activating a loop segment counts a seam in the next `played` report (the timeline then reports `finished`); activating the song-start segment ends the count-in part of the reports.

**Transport semantics (alphaTab `AlphaSynthBase` parity).** The timeline decides and reports; the renderer carries out its transport commands.
- `play` is accepted only with a loaded MIDI while not playing; otherwise ignored without a message. `pause` while not playing is a no-op.
- `stop` and the natural end rewind to the playback range start (tick 0 without a range) with a seek-flagged `positionUpdate` and `stateChanged(Paused, stopped=true)`; the natural end sends `finished` first. With the renderer as clock the natural end is the renderer's end report, after the listener has heard the 80 ms end ramp.
- `setPlaybackRange(start, end)` (`end = 0` clears) seeks to `start` when a MIDI is loaded and answers `playbackRangeChanged`; every seek is clamped into the range. The renderer stores range and loop flag only, to render the end and the loop seam ahead.
- Count-in: see *Metronome → Count-In*. It leads into the current position (after pause, after a seek while stopped, after a seek during the count-in); a pause during the count-in keeps that position.
- One-shots (`playOneShot`): see *One-Shot Sounds*. They never change the phase, state or position of the song.
- `resetChannelStates` clears the program and pan overrides, mute, solo and both transposition layers of every channel; voices, controllers and the position stay.
- MIDI tempos are clamped to at least 1 BPM (`TickSampleConverter.sanitizeMicrosecondsPerBeat`) in the parser, converter and sequencer.

**Deliberate differences from alphaTab (adapter shims, FX13).** alphasynth2 events are finer-grained; an `IAlphaSynth` adapter maps them:
- One-time MIDI (alphaTab `playOneTimeMidiFile`, `playBeat`, `playNote`) plays as a one-shot on top of the song instead of pausing it; the adapter's `state` is the song state.
- `countInFinished` (no alphaTab equivalent; alphaTab re-emits `stateChanged(Playing)` at the count-in end) is sent by the timeline when the renderer reports the whole count-in as rendered (`countInRendered`), with the song continuing behind the buffered count-in audio; song positions start when the listener hears the song start. alphaTab has no position events during the count-in either.
- A seek during the count-in restarts the count-in towards the new target (alphaTab lets the running count-in finish); the seek is reported with the song tick.
- `play()` on `SynthPlayer` returns a mirror-based prediction; the timeline applies the authoritative guard. Since the timeline runs in the calling thread, the mirror is current when a call returns, except for a call made inside an event handler of the player, which is queued. alphaTab's worker API returns `true` unconditionally.
- Transposition: alphaTab applies the live layer to new percussion notes too and only skips re-pitching sounding percussion voices; alphasynth2 ignores the live layer on percussion channels altogether.
- Exporter: chunk `currentTick` is the chunk's start tick (time matches alphaTab); the adapter reports `nextTick` as alphaTab's end-of-chunk `currentTick`, and `null` instead of `undefined` at the end. `AudioExportOptions.useSyncPoints` becomes `syncPoints` (adapter passes the score's sync points, or `[]` when the flag is off); with `playbackRange` set, the export clock starts at the range start's backing-track time. Chunk `endTick`/`endTimeMs` are the whole song's end (backing-track end with sync points) whatever the range, as in alphaTab; the range only bounds what is rendered.
- Logging: alphaTab's `Logger.logLevel` maps to `SynthPlayer.logLevel`; alphaTab's `ILogger` takes variadic details, `ILogger` here takes `(category, msg)`.
- Backing track: `finished`, loop and range handling run in the `PlaybackTimeline` (see *Timeline and Clock Inputs*); the adapter applies `externalSeekRequested` through the media output's `seekTo` and still maps the media `ended` event, which stops the player without a `finished` event.
- `midiEventsPlayed`: batches are in ascending dispatch order (alphaTab reverses each batch) and hold alphasynth2 `MidiEvent` records, which the adapter maps to alphaTab event classes: `AlphaTabMetronomeEvent(tick, counter, durationInTicks)` ↔ `metronomeClick` (`beatInBar`, `durationTicks`; create with `MidiSequencer.metronomeClick`), `AlphaTabRestEvent(channel)` ↔ `userEvent` (`id` 0xf1 = `MidiEventType.AlphaTabRest`, `value` free, e.g. the track). They are the objects of the loaded song on every platform, as the timeline in the calling thread reports them from its own copy.

**MIDI subsystem:**

- **`MidiParser`** — Parses Standard MIDI Files (format 0/1) into `MidiFile` with tick-based events, tempo map, and time-signature map. Recognizes GM/GS SysEx messages (GM Reset, GS Reset, percussion mode change, master volume, master tuning, master key shift, reverb type, chorus type) and channel pressure. The tick→sample conversion and metronome generation happen in the sequencer, not the parser.
- **`MidiSequencer`** — Event sequencer with tick-based external interface. On `load(MidiFile, sampleRate)`, converts tick-based `MidiEvent` objects to internal `SynthEvent` objects with sample positions, merges synthetic tempo/time-signature/metronome events, and builds a `TickSampleConverter`. Duration is the sample position of the last event +1 (minimal padding); the worker handler adds the ramp buffer on top for display duration. Dispatches events by sample position internally, tracks `currentTick` alongside `currentSample`, provides `seek(tick)`.
- **`GmProgramNames`** — Static lookup table for General MIDI program names.
- **`WavExporter`** — Offline WAV renderer (synchronous, no audio thread needed).

### Worker Protocol (`SynthWorkerProtocol.ts`)

The messages between a `SynthPlayer`, its timeline and the timeline's renderer are one discriminated union type:

```typescript
/** @discriminated cmd alphasynth. */
type AlphaSynthWorkerMessage =
    | { cmd: 'alphasynth.loadMidi'; events: MidiEvent[]; tempoMap; timeSigMap; ticksPerBeat; durationTicks }
    | { cmd: 'alphasynth.seek'; tick: number }
    | { cmd: 'alphasynth.setPlaybackRange'; startTick; endTick }
    | { cmd: 'alphasynth.setLoopEnabled'; enabled }
    | { cmd: 'alphasynth.play' } | { cmd: 'alphasynth.pause' } | { cmd: 'alphasynth.stop' }
    | { cmd: 'alphasynth.positionUpdate'; currentTick; currentTime; endTick; endTime; isSeek }
    | { cmd: 'alphasynth.stateChanged'; isPlaying; stopped }
    | { cmd: 'alphasynth.bankLoaded' } | { cmd: 'alphasynth.bankRemoved'; bankId }
    | { cmd: 'alphasynth.soundFontLoadFailed'; message }
    | { cmd: 'alphasynth.seekTime'; timeMs } | { cmd: 'alphasynth.setMidiEventsFilter'; mask: Int32Array }
    | { cmd: 'alphasynth.applyTranspositionPitches'; pitches: Map } | { cmd: 'alphasynth.setChannelTranspositionPitch'; channel; semitones }
    | { cmd: 'alphasynth.midiLoaded'; endTick; endTime; originalTempo; modifiedTempo } | { cmd: 'alphasynth.midiLoadFailed'; message }
    | { cmd: 'alphasynth.playOneShot'; events; tempoMap; timeSigMap; ticksPerBeat; durationTicks; portCount; options: OneShotOptions }
    | { cmd: 'alphasynth.releaseOneShot' } | { cmd: 'alphasynth.oneShotStarted'; durationMs }
    | { cmd: 'alphasynth.midiEventsPlayed'; events: MidiEvent[] }
    | { cmd: 'alphasynth.finished' }
    | { cmd: 'alphasynth.setInterpolationMode'; mode } | { cmd: 'alphasynth.setBankSelectMode'; mode }
    | { cmd: 'alphasynth.externalTimeUpdate'; timeMs } | { cmd: 'alphasynth.externalSeek'; timeMs }
    | { cmd: 'alphasynth.mediaLine'; line: MediaLine }
    | { cmd: 'alphasynth.transport'; action: TransportAction; tick; generation }
    | { cmd: 'alphasynth.played'; generation; part: PlayedPart; frames; sample; seams; seamEndSample; periodic }
    | { cmd: 'alphasynth.countInRendered'; generation }
    | { cmd: 'alphasynth.setOutputLatency'; latencyMs }
    | { cmd: 'alphasynth.destroy' } | { cmd: 'alphasynth.destroyed' }
    | ... // ~50 total variants
```

This follows the alphaTab pattern (`AlphaTabWorkerProtocol.ts`). The transpiler generates platform-specific serialization for each variant based on the `@discriminated` annotation.

Four directions use it:
- **Player → host.** The player's commands. `TimelinePlayerOutput` hands them to the timeline and, where they concern rendering, to the renderer: mixer, sound fonts, one-shots and exports, and what the renderer needs to render ahead (the song, playback range, loop flag, count-in volume, events filter, speed).
- **Host → renderer.** The timeline's transport as `alphasynth.transport { action, tick, generation }` (`TransportAction` play, play with count-in, pause, seek, stop) and speed changes as `setPlaybackSpeed`, both from `PlayedFramesClockInput`; while a media drives the time instead the media's line (`mediaLine`), and `followTransport` when the played frames take over.
- **Renderer → host.** `alphasynth.played` reports and `countInRendered`, which go to the timeline; the renderer's `stateChanged`, `midiLoaded` and `oneShotStarted`, which the host consumes (`WebAudioOutput` reads `stateChanged` and `oneShotStarted` on the way to suspend an idle context); the sound-font and export replies.
- **Timeline → player.** `positionUpdate`, `midiEventsPlayed`, `stateChanged`, `finished`, `playbackRangeChanged`, `midiLoaded` / `midiLoadFailed`, `countInFinished` and `externalSeek`. The timeline answers sound-font loads in every player; while the synthesizer plays the song its `bankLoaded` waits for the renderer's, and the renderer's `exporter.*` replies reach the player unchanged.

**Generations.** A report can be under way while the timeline has already moved on. `PlayedFramesClockInput` numbers its transport commands; the renderer stamps every report with the generation of the last command it carried out, and the input drops reports of older generations. Example: the song plays at 10 s and the user seeks to 40 s; the timeline reports the seek before the setter returns and sends "seek, generation 7"; a report "played up to 10.05 s, generation 6" posted just before arrives afterwards and is dropped, so the cursor never jumps back. Inside the renderer, flush epochs do the same for the sink's reports.

**Played reports.** `alphasynth.played { generation, part, frames, sample, seams, seamEndSample, periodic }`: the part the played frames belong to (`PlayedPart.Song`, `CountIn`, `Settled` — the position a pause fade reached, `End` — the last frame of the end ramp has been played), the frames played since the last flush, the song sample of the last played frame (`_seekSample + (frames − baseline) × speed`, clamped to the song end), the loop seams played since the command with the end sample of the pass before the last of them, and whether the report carries a periodic position. The renderer reports at the first played frames after a command, then whenever 50 ms of output have passed (periodic), when the output has played the end of a 64-frame block holding an event the filter selects, and when the part changes or a seam is played: at most one message per played-frames notification of the sink.

Setting up the audio transport is not part of this protocol; the web transport has its own web-only messages (`webaudio/WebTransportProtocol.ts`).

### Three-Thread Model (Web Audio)

```
Main Thread                      Worker Thread                     AudioWorklet Thread
┌──────────────────────┐        ┌────────────────────┐            ┌─────────────────────┐
│ SynthPlayer           │        │ SynthWorkerHost     │            │ SynthProcessor       │
│ TimelinePlayerOutput  │─ctrl──▶│  SynthWorkerHandler │──chunks───▶│  PortAudioConsumer   │
│  PlaybackTimeline     │◀played─│  PortAudioSink      │◀─returns───│  (queue, fade, epoch)│
│ WebAudioOutput        │        └────────────────────┘  (port)    └─────────────────────┘
│ (context, node)       │
└──────────────────────┘
```

No `SharedArrayBuffer`: the page needs no cross-origin isolation. `WebAudioOutput` (built from `WebAudioOutputOptions`: `createWorker`, `addWorkletModule`, `processorName`, `context`, `bufferTimeMs`, `outputMode`) creates a `MessageChannel` once and transfers one end to the worker (`alphasynth.transport.initialize`) and, once the context runs for the first time and the node is created, the other to the consumer (`alphasynth.transport.connect`); afterwards the main thread only carries control messages, so main-thread jank cannot starve the audio. The sink owns a pool of `ceil(bufferTimeMs / 2 / chunk)` transferable chunks of 1024 frames (≈ 250 ms rendered ahead at the default 500 ms); a chunk returned by the consumer is both the render credit and the position report (`epoch`, frames played). The engine renders at the context rate (a new `AudioContext()` uses the device rate). `outputMode` `Auto` uses the AudioWorklet in secure contexts and falls back to a `ScriptProcessor(4096)` consumer on the main thread (same `PortAudioConsumer`). An owned context is suspended 250 ms after playback pauses/stops, or after the end of the last one-shot (`oneShotStarted` carries its duration) if that is later, and resumed on play, `playOneShot` and `activate`. Device selection uses `SynthOutputDevice` records (`deviceId`, `label`, `isDefault` — alphaTab's `ISynthOutputDevice` fields) through `ISynthOutputDevices` (`enumerateOutputDevices`/`getOutputDevice`/`setOutputDevice`, all `@async`; transpiled, so native outputs can implement it): one entry per `groupId`, the default flagged by alphaTab's rules, `setSinkId` where available (`null` = default, which `getOutputDevice` reports as `null`). Messages sent before `init()` are kept and delivered after the transport setup; `destroy()` terminates the worker, disconnects the node and closes an owned context. If the context has run, the AudioWorklet processor ends first (`alphasynth.transport.end`, for which a suspended owned context is resumed) and the context closes on its answer; a context that never ran closes at once.

Position is output-driven: only frames the consumer has played count; queued and in-flight frames never advance it. The worker maps the consumer's reports to song samples and posts `played` reports to the page, where the timeline turns them into positions with the same formula (tick from the sample through the tempo map, time divided by the playback speed, both clamped to the end): with the first report of played frames after a command (play, seek), then once 50 ms of output have passed since the previous periodic report (web: every third 1024-frame chunk, 64 ms at 48 kHz). It is one thread hop, as for any reply of the worker. The timeline reports state changes inside the player's call; the worker's own `stateChanged` only tells `WebAudioOutput` whether something plays.

**Pause** stops generation at once and flushes with an 80 ms fade that the consumer applies to the audio being heard; the consumer's final report for the faded epoch gives the exact frames played, the handler seeks the sequencer there (`PauseFade` → `Idle`) and reports the settled position, which the paused timeline takes as a seek. A seek during the fade replaces the pause position and the player stays paused.

End-of-song uses a two-phase pattern: (1) the render loop detects the sequencer end or range boundary, starts an 80ms master ramp to silence (`FinishRamp` phase), and stops generating; (2) the output drains the remaining ramp audio (`FinishDrain` phase), and when `onSamplesPlayed` reports all frames consumed, the worker reports the end and returns to the range start on its own (with the loop on it renders the seam instead and counts it in the next report). The timeline then reports `finished` and the stop (or the loop start). Duration reported to the UI uses the real MIDI boundaries; the ramp is an internal detail and position is clamped to `[0, endSamples]` in the output-driven position reporting.

See `docs/reference/cross-platform-audio-threading.md` for the equivalent C# and Kotlin threading models.

### Native Hosts (C#, Kotlin/Android)

```
Main/UI Thread                     Worker Thread                          Audio Thread
┌────────────────────────┐         ┌──────────────────────────┐           ┌──────────────────────────┐
│ SynthPlayer             │─Post──▶│ ManagedThreadSynthWorker  │──write──▶ │ device adapter            │
│ ManagedThreadSynthOutput│◀post-  │ (JavaThreadSynthWorker)   │  [SPSC    │  NAudioSynthAudioProvider │
│ (JavaThreadSynthOutput) │ ToMain─│  SynthWorkerHandler       │   ring]   │  AudioTrackSynthOutput    │
└────────────────────────┘         │  SynthAudioSink (producer)│◀─reports─ │  HeadlessAudioOutput      │
                                   └──────────────────────────┘ + wake    │  SynthAudioSink.read      │
                                                                          └──────────────────────────┘
```

The worker thread runs a Web-Worker-like event loop (control messages → microtasks → audio signal → `scheduleTimeout` tasks, idle = blocking wait) and owns the handler; nothing else touches it. `SynthAudioSink` is the native `ISynthAudioSink`: a float ring with volatile absolute frame counters, flushes as an ordered linked list of immutable requests (epoch, write position, fade frames), and a fixed report ring back to the worker. Its consumer reproduces `PortAudioConsumer` exactly: a flush fades the audio about to play (linear, copied out so the ring space frees at once), drops the rest of the old epoch, and reports the faded epoch's final count before the new epoch; underruns are silent and do not count. The audio thread never blocks or allocates; it wakes the worker after each callback that consumed audio. Device adapters pull from the ring and run for the player's lifetime (pause/stop/seek are sink flushes). The player and its `TimelinePlayerOutput` live on the UI thread; the handler's `played` reports reach the timeline through the thread host's posting to that thread, like every other reply. Positions advance with frames handed to the device; a device that sets `OutputLatencyFrames` (its buffer: configured DirectSound latency, measured `AudioTrack` latency) gets each report of the playing epoch held back until it has pulled that many further frames, so positions follow the audible audio (flush and fade reports stay immediate).

---

## Design Principles

- **Pull-based, synchronous audio.** The host calls `synthesize(output)` to pull frames; there are no push callbacks and no async.
- **Zero-allocation hot paths.** All buffers required by `synthesize`, `processBlock`, and `updateParameters` are pre-allocated at construction. No heap allocations occur during rendering. On the JS target this also means no floating-point value crosses a call boundary in the render path as an argument or return value (V8 boxes those whenever the call is not inlined): per-block values reach the DSP objects through fields and typed arrays (`BiQuadFilter.cutoffCents/resonanceCB` + `applyParameters`, `VoiceRenderBuffers.pitch`, `Envelope.value` backed by a field, modulator source values in the `ModulatorProcessor.evaluate` scratch, clamped generators in `Voice._genValues`), and helpers that such code calls with a floating-point value either take it in a typed array (`SynthHelper.centsToMultiplierInPlace`) or are written out at the call site (envelope level and step counts, the filter's resonance lookup). The same holds for the note-on/off path, so a song allocates nothing per note once V8 has optimised the per-note functions (about 140 s into a dense song). Event paths (`noteOn`, `noteOff`, `controlChange`, `pitchBend`) iterate `VoicePool.activeVoiceAt` instead of allocating callback closures. Exceptions: `VoicePool` growth when the polyphony exceeds its previous peak. Guard: `packages/alphasynth-bench/test/alloc-guard.test.ts` (poly, song, CC and pitch-bend storms in a warmed-up window).
- **Control-rate updates.** Modulator sums, pitch (when unmodulated), filter coefficients and the base gain are recalculated once per 64-sample control block (~689 Hz at 44.1 kHz), not per sample; LFOs and the mod envelope advance per block unless a per-sample destination needs them (see Voice DSP).
- **Table-driven math.** Hot-path conversions (cents→multiplier, centibels→linear, curve shapes) use `MathTables` lookup tables rather than `Math.pow`/`Math.log`.
- **Strict OOP.** Classes and numeric enums only. No union types, no `any`, no `async`.

---

## Engine Constants

Defined in `packages/alphasynth/src/core/SynthConstants.ts`:

| Constant | Value | Meaning |
|----------|-------|---------|
| `ControlBlockSize` | 64 | Samples per control-rate block |
| `DefaultSampleRate` | 44100 | Default host sample rate in Hz |
| `DefaultVoicePoolSize` | 128 | Initial voice pool capacity |
| `VoicePoolGrowthBatch` | 32 | Voices added per pool growth step |
| `VoicePoolHardMax` | 512 | Absolute voice pool ceiling |
| `GeneratorCount` | 61 | Generator slots per region (SF2 §8.1.3) |
| `MidiChannelsPerPort` | 16 | MIDI channels per port (fixed by MIDI spec) |
| `MinPlaybackSpeed` | 0.1 | Lower clamp for `SynthPlayer.playbackSpeed` (1/10× tempo) |
| `MaxPlaybackSpeed` | 8.0 | Upper clamp for `SynthPlayer.playbackSpeed` (8× tempo) |
| `OutputGain` | 0.25 | Linear gain of the mix at unity master volume, the reference level (see Output Level) |

---

## Playback Speed (pitch-preserving time-stretch)

`SynthPlayer.playbackSpeed` (clamped to `[MinPlaybackSpeed, MaxPlaybackSpeed]`, default 1.0) time-scales the MIDI timeline while leaving pitch untouched. Because the synthesizer runs in absolute sample time and only *when* MIDI events fire is affected by speed, no phase-vocoder / WSOLA DSP is needed — envelopes, LFOs, oscillators, and effects process exactly as they do at speed 1.0.

**Single-unit invariant — internal state is in song-samples, reported time is wall-clock.**
- `MidiSequencer._samplesPerTick` stays in *song-samples per tick* regardless of speed. Tempo-change dispatch recomputes it from the tempo map without a speed divisor.
- `MidiSequencer._currentSample`, `MidiSequencer._durationSamples`, `SynthWorkerHandler._endSamples`, and `SynthWorkerHandler._seekSample` are *song-samples* (speed-agnostic). Events carry their pre-baked song-sample positions from `_toSynthEvents`.
- `advance(blockSize)` is the single place speed enters: `_currentSample += blockSize * _playbackSpeed`. Event dispatch (`samplePosition < blockEnd`) and tick accumulation (`songStep / _samplesPerTick`) both fall out correctly without further changes.
- Reported `currentTime` / `endTime` are wall-clock milliseconds: `songSample / sampleRate * 1000 / _playbackSpeed`. `currentTick` / `endTick` are song-units (unchanged by speed).

**Output-driven position math.** The buffered output is physical audio at the output rate — unaffected by speed. The output-sample formula is:

```
songSample = _seekSample + (_outputFramesPlayed - _baselineFramesPlayed) * _playbackSpeed
```

A mid-playback speed change (which MUST NOT flush the ring — a slider drag would dropout) rebases `_baselineFramesPlayed` to the current `_outputFramesPlayed` and anchors `_seekSample` at the song-sample position computed under the *old* speed. The pre-change portion of the ring therefore continues to report in old-speed units until consumed; post-change frames switch cleanly to the new speed's units.

**Rate-discontinuity masking.** A 64-sample master micro-fade (`startMasterRamp(1.0, 64)`) is applied on speed change. At a typical 44.1 kHz host this is ≈ 1.5 ms — below the perceptual threshold for a click but enough to smooth the rate boundary.

**Count-in & loop transitions under non-unity speed.** Both queue a position segment anchored at an absolute `(startFrame, songSample)` pair (the frame where the new audio begins, the resume or loop-start sample), so a speed rebase in between does not move the transition point.

**Voice-pool pressure at slow speeds.** Because envelopes remain in absolute sample time, holding a slower tempo means more voices overlap in wall-clock — a sustained chord at 0.25× holds 4× longer in real seconds. The voice pool grows as needed (up to `VoicePoolHardMax`). Rare practical concern; flagged for awareness.

---

## MIDI Event Subscription (`midiEventsPlayed`)

The player reports the MIDI events the listener has heard, like alphaTab's played-events queue (`AlphaSynth.ts`: events synthesized per buffer, emitted at the position update that passes their time). The timeline takes them from its own copy of the song at the position its clock input moves it to: the song sample of each `played` report with the renderer as clock, the media time in the media modes. Whatever the timeline's sequencer passes over is a candidate: main-song events, generated or loaded metronome clicks, count-in clicks (from the timeline's copy of the count-in), events after a loop seam and `userEvent`s. One-shots have their own sequencer and are never reported. Nothing crosses the thread boundary per event.

**Filter.** `SynthPlayer.setMidiEventsFilter(mask)` sends an `Int32Array` indexed by `MidiEventTypeCode` (19 codes, one per `MidiEvent.type` tag; `MidiEventTypeCodes.buildFilter` / `buildFilterFromAlphaTabTypes`); `clearMidiEventsFilter()` sends an empty one. The host gives it to the timeline, which reports the events that pass, and to the renderer, which uses it only to time its reports: when the output has played the end of a 64-frame block holding a selected event, the next played-frames notification sends a report even before the periodic one is due. Without a selected type nothing is reported and the renderer sends periodic reports only.

**Report.** On each report the timeline plays its sequencer through to the reported position and sends the selected events before it as one `alphasynth.midiEventsPlayed` batch in dispatch order (ascending tick), then the position. Seeks, pauses and stops move the timeline without events, so events whose audio is not heard are never reported; alphaTab clears its queue on seek alike. A filter change applies from the timeline's position on, which is the heard position. The main thread hands each batch to the `midiEventsPlayed` emitter and to the `MidiEventsListener` installed with `setMidiEventsListener`.

**Application events and explicit metronome clicks.** The MIDI model carries two event kinds for hosts:
- `userEvent` (`channel`, opaque `id` and `value`): never rendered, reported at its tick through `midiEventsPlayed` when its type is selected. alphaTab maps `AlphaTabRest` onto it (`fromAlphaTabType(0xf1)` → `UserEvent`).
- `metronomeClick` (`key`, `velocity`, `beatInBar`, `durationTicks`): when the loaded events contain clicks (`MidiSequencer.hasMetronomeClicks`), they are the metronome — the sequencer generates no grid from the time-signature map — and the count-in aligns to them (`findMetronomeClick`). alphaTab places `AlphaTabMetronome` events bar by bar, so pick-up bars keep their beat numbers; `MidiSequencer.metronomeClick(tick, beatInBar, durationTicks)` builds one with the default click key and accent velocity.

**alphaTab type mapping.** `MidiEventTypeCodes.fromAlphaTabType(alphaTabType: number)` maps alphaTab's `MidiEventType` values (0x80 = `NoteOn`, 0x90 = `NoteOff`, 0xb0 = `ControlChange`, 0xc0 = `ProgramChange`, 0xe0 = `PitchBend`, 0x51 = `TempoChange`, 0x58 = `TimeSignature`, 0xf2 = `AlphaTabMetronome` → `MetronomeClick`, 0xf1 = `AlphaTabRest` → `UserEvent`, 0x60 = `PerNotePitchBend` → `NoteBend`); other alphaTab-only types (`EndOfTrack`, deprecated `SystemExclusive` / `Meta`) return `-1` and are dropped by `buildFilterFromAlphaTabTypes`.

**Granularity.** With the renderer as clock an event is reported with the first played-frames notification after the output played the end of its 64-frame block (web: one notification per 1024-frame chunk); in the media modes with the media update or the 50 ms tick that passes it.

---

## Transposition

Two additive per-channel key-shift layers (alphaTab `TinySoundFont`): the song layer (`SynthPlayer.applyTranspositionPitches(Map)`, replaced as a whole) and the live layer (`setChannelTranspositionPitch(channel, semitones)`). The worker keeps them in a `ChannelTransposition`, which `MidiSequencer` reads at dispatch: the key of every note-on, note-off and per-note bend gets `song + live` added before the synthesizer sees it, so the shifted key also selects the sample zone (a different sample on multi-sampled presets, unlike a cents offset). The live layer is ignored on percussion channels (channel 9 of every port). A change moves the sounding voices of non-percussion channels by the difference (`Synthesizer.shiftVoiceKeys`: the voice key changes, so they re-pitch from the next block in their zone and later note-offs still match). `resetChannelStates` clears both layers; the exporter's `channelTransposition` is the song layer. The core `ISynthesizer.setTranspose` cents offset is not used by the player.

---

## One-Shot Sounds (playBeat / playNote)

`SynthPlayer.playOneShot(events, tempoMap, timeSigMap, ticksPerBeat, durationTicks, portCount, options)` plays a short MIDI passage once (a clicked beat or note) on top of whatever plays, in every playback mode. Nothing on the song's path is shared, so the song's phase, position, epochs, played-events report, loop, range and `finished` are the same with and without one-shots.

**Rendering.** The handler keeps one `OneShotRenderer`, created on the first request and released by `alphasynth.releaseOneShot` or `destroy`. It owns its own `Synthesizer` and `MidiSequencer` and plays from the song synthesizer's bank registry (`Synthesizer.shareSoundBanks`: the same `SoundBankManager` object, not owned, so bank loads and removals are visible at once and releasing the renderer leaves the banks intact). Every request resets the renderer's synthesizer (`reset()`: voices, controllers, programs, effect tails) and applies `OneShotOptions` (master volume, playback speed, channel mix volumes, program and pan overrides, channel key shifts = song + live transposition layers) plus the song synthesizer's bank select mode, interpolation and master tuning; the host's reverb and chorus type are forwarded when set. Mute, solo, metronome, count-in, loop and range do not apply. The buffer (allocated per request, outside the render hot path) holds the MIDI duration plus the release tail: rendering ends after 2048 frames below −80 dB, at 3 s of tail or at 10 s in total; a cut at a limit fades out over 20 ms. Without a loaded bank the request logs a warning and nothing is rendered.

**Slices.** A request is a job; a new one replaces the job still rendering, a bank load or removal cancels it. The job renders at most `oneShotFramesPerSlice` frames (default 4096) per `scheduleTimeout` task, so the song's render bursts, played-frame reports and control messages run between two slices. On SF3 banks the presets the request plays join the decode queue (`DecodeRequestPlanner.fromEvents`) and rendering starts once the queue is empty. The complete buffer goes to `sink.playOneShot(buffer, frames, fadeFrames)` (10 ms replace fade), and `alphasynth.oneShotStarted { durationMs }` is sent.

**Delivery.** Each sink treats the one-shot as a second input: it is added to the output after the song frames are counted, never counted as played, belongs to no epoch and is untouched by flushes; a new one-shot replaces the sounding one, which fades out over the given frames. Web: `PortAudioSink` transfers the buffer in a `{ t: 'oneShot' }` port message outside the chunk pool, and `PortAudioConsumer.render` mixes it (worklet and ScriptProcessor alike). Native: `SynthAudioSink` (C#, Kotlin) takes it through a single pending slot (`Interlocked.Exchange` / `AtomicReference.getAndSet`) that `Read` swaps out and mixes after the ring copy, without allocating. alphaTab's `SynthOutputAudioSink` (deprecated `AlphaSynth`) mixes it into the frames handed to `addSamples`, alone while no song frames are staged, without adding them to the frames sent, which bound the reported played frames. In backing-track and external-media mode one-shots play on the renderer of the `TimelinePlayerOutput` (see *Timeline and Clock Inputs → The host and its renderer*), which the first one-shot creates when sound fonts are kept, with the kept mixer state and copies of the sound-font bytes the `PlaybackTimeline` keeps.

---

## Audio Exporter (offline rendering)

alphasynth2 exposes a pull-based chunked offline audio exporter that coexists with live playback. Three layers, all in `packages/alphasynth/src/player/`.

**Layer 1 — `AudioExporterCore` (sync).** Wraps a dedicated `Synthesizer` + `MidiSequencer` with no shared state against the live-playback instance. Lifecycle: `loadSoundBanks(buffers)` → `loadMidi(events, tempoMap, timeSigMap, ticksPerBeat, durationTicks)` → `applyOptions()` → `render(samplesRequested): AudioExportChunk | null` (loops to `null`) → `destroy()`. Block size matches the synthesizer's internal `ControlBlockSize` (64 samples) for sample-accurate event dispatch. `applyOptions()` computes the playback-range sample boundary once so the render loop does not re-evaluate the range per block. `WavExporter` iterates this core into `WavWriter`; the offline WAV renderer and the worker-dispatched exporter share one render path.

**Layer 2 — `SynthWorkerHandler` dispatch.** A `Map<number, AudioExporterCore>` keyed by `exporterId` holds one isolated core per concurrent export. Three handlers — `_handleExporterCreate`, `_handleExporterRender`, `_handleExporterDispose` — respond to `alphasynth.exporter.{create,render,dispose}` messages with `alphasynth.exporter.{created,rendered,error}` replies. try/catch wraps every entry so malformed requests become `exporter.error` replies rather than a dead worker. Each render request produces one `rendered` reply with the requested length (or the rest of the song); the request length bounds how long one render keeps the worker busy, so a caller that plays live at the same time requests short chunks.

**Layer 3 — `AudioExporter` Promise facade (`@async`).** Main-thread class with `render(milliseconds): Promise<AudioExportChunk | null>` and `destroy(): void`. A second `render` while the first is in flight rejects with `Error('render already in progress')`. An `exporter.error` reply rejects the in-flight Promise; if no render is pending when the error arrives it is stored and the next `render` call rejects with it. No `async`/`await` keywords — Promises are constructed explicitly so the transpiler emits Kotlin `suspend fun` / C# `Task`-returning methods (alphaTab precedent; the `@async` TSDoc tag flags Promise-returning methods for the transpiler).

**Bank-source handling — one policy, two paths.** The exporter's bank bytes come from either the live handler's cache (inherit path) or caller-supplied buffers (supply path). `SynthWorkerHandler._loadedBankBuffers: Array<ArrayBuffer>` holds the buffers of the loaded banks: the banks of the live synth and of every exporter are read-only views on the same bytes, so a font is in memory once per renderer. `removeBank` drops its buffer. When `options.soundFontBuffers` is empty and `inheritBanks === true`, the isolated synth loads the same buffers. Caller-supplied buffers (transferred across `postMessage`) always win over inherited ones. If `inheritBanks === true` AND the cache is empty AND no buffers are supplied, the exporter renders without banks: silence with the song's length and the regular chunk tick/time reporting (external-clock playback for backing tracks and external media loads no banks). `inheritBanks === false` without buffers produces an `exporter.error`.

**API.** `SynthPlayer` exposes a Promise facade as the primary entry plus the underlying raw protocol calls for hosts that drive the exporter directly:

- `createAudioExporter(options, events, tempoMap, timeSigMap, ticksPerBeat, durationTicks): Promise<AudioExporter>` — `@async` primary entry. Returns an `AudioExporter` whose `render()` Promise yields each chunk.
- `createAudioExporterCallback(...)`, `renderAudioExporter(id, ms)`, `disposeAudioExporter(id)` — raw protocol entry points for hosts that prefer to own the id and drive the worker directly. Worker replies are demultiplexed internally to the Promise facades; there is no public observation event surface for exporters because each render is a single producer/consumer pair (already covered by the Promise).

New exported `@record` types: `AudioExportOptions`, `AudioExportChunk`. The chunk's `currentTick` / `currentTimeMs` report the START of the rendered region (pre-render position); `nextTick` is the tick after the chunk. alphaTab's `currentTime` is the chunk start too, but its `currentTick` is the end-of-chunk tick — an adapter maps that to `nextTick`. `null` is the terminal-chunk sentinel (not `undefined` — follows the established alphasynth2 nullable-record convention). The six new protocol variants (`alphasynth.exporter.create/render/dispose` + `created/rendered/error`) follow the flat-field shape of `alphasynth.loadMidi`.

**`AudioExportOptions.playbackSpeed`** applies the sequencer's playback speed per export by forwarding the value to `AudioExporterCore.applyOptions → sequencer.setPlaybackSpeed`. A 1.5× render produces `native_duration / 1.5` output samples with the song-content-per-sample ratio scaled (pitch shifts ~+7 semitones — no PSOLA). `1.0` renders exactly as without the option (pinned by unit tests). The render loop derives its range-end check from `sequencer.currentSample` rather than a parallel counter so speed ≠ 1 doesn't drift the exit condition.

---

## Timeline and Clock Inputs (all modes)

Every player's position lives on a **`PlaybackTimeline`** in the calling thread, hosted by `TimelinePlayerOutput` and moved by one clock input at a time: `MediaClockInput` on the media's times while a media drives the time, `PlayedFramesClockInput` on the frames the renderer reports as played while the synthesizer plays the song with a sound font and no media drives it, and `WallClockInput` on the platform clock otherwise (silent playback).

In backing-track and external-media playback a media (an `<audio>` element, a video, a host's player) defines the time, and the player follows it. Users rely on one contract: when the media's time update returns (alphaTab's `IBackingTrackSynthOutput.timeUpdate`, `IExternalMediaSynthOutput.updatePosition`), `tickPosition`/`timePosition` are current and `positionChanged` has fired. Following the media therefore happens in the thread that receives the media times, on a **`PlaybackTimeline`**; no synthesizer, synthesis thread or audio device takes part in it. A renderer, the platform's synthesis output, joins only for one-shots and, while the synthesizer is enabled, to play the song following the timeline's media line.

### The timeline (`PlaybackTimeline`)

`PlaybackTimeline` speaks the worker protocol of `SynthPlayer`, so `SynthPlayer` and alphaTab's adapter send and receive the same messages as with a synthesis worker. It is hosted in `TimelinePlayerOutput` (calling thread, run to completion on an `InProcessWorkQueue`), which alphaTab's `SynthPlayerFactory` builds for every player: `createPlayer` without a media, `createExternalPlayer` with one. Its host implements `PlaybackTimelineOutput`: `SynthWorkerOutput` plus `sendToRenderer`, the `clock` (`ISynthClock`, null for a host without one; a monotonic millisecond clock comparable across threads: `performance.timeOrigin + performance.now()` on the web, `Stopwatch` on .NET, `System.nanoTime()` on Android) and `startTicking(intervalMs)`/`stopTicking()`, a periodic `tick()` queued like all other work.

The timeline holds the song as a `MidiSequencer` without a synthesizer (`advance(null, samples)` and `seek(tick)` pass events over without dispatching them; tempo changes still move `currentTick`), the play state, the position in media ("sync") milliseconds, loop and playback range, sync points, playback speed and the played-events filter. It alone reports `positionUpdate`, `midiEventsPlayed`, `stateChanged`, `finished`, `playbackRangeChanged`, `midiLoaded` and `externalSeek`. With a media as clock it moves only through two operations:

- **Play through** (`playTo(syncMs)`): when `syncMs` lies ahead of the position, the sequencer advances, the events in between that pass the filter are reported in order (`midiEventsPlayed`), then the position (not a seek); a target at or behind the position leaves it standing, so positions never move backward outside a seek.
- **Jump** (`jumpTo(syncMs)`): the sequencer seeks; the position is reported as a seek, without events.

Both end with the end check (only for inputs that do not render ahead, `ITimelineClockInput.rendersAhead`): while playing, once the tick reaches the playback range end (the song end without a range) the timeline sends `finished`, then either restarts at the range start (seek-flagged `positionUpdate`, playback continues) or stops there (`positionUpdate` seek, `stateChanged(stopped)`). Seeks of the user, loop restarts, range starts and the rewind of a stop also send `alphasynth.externalSeek { timeMs }`, the target mapped through the sync points, which `SynthPlayer.externalSeekRequested` surfaces and the host applies to the media. While a media drives the time `play` starts without a count-in (the count-in volume goes to the renderer's mixer only), mixer, one-shot and decode messages are ignored, and `exporter.create` and `exporter.render` are answered with `exporter.error`. With the renderer as clock a play with a count-in volume above 0 starts with a count-in (see *The played-frame clock input*), and sound fonts and exports go to the renderer.

**Sound fonts** are validated (in every player) and kept as bytes, never decoded: `loadBank` runs the RIFF checks of `Sf2SoundBank.load` (`Sf2Reader.parse`, `Sf2Reader.validate`), assigns an id from the timeline's own counter and answers `bankInfo` (with the `INAM` name) and `bankLoaded`, or `soundFontLoadFailed`. The host copies the bytes (`loadedBankBuffers`, ids in `loadedBankIds`) to its renderer.

**Playback speed.** The media changes its rate itself. The timeline's speed scales the reported times (`currentTime`/`endTime` = song time / speed, as in synthesized playback); `currentTick` is the song tick. A speed change reports the position anew (as a seek) and restarts the clock input's line.

### The clock input (`ITimelineClockInput`, `MediaClockInput`)

The timeline never decides on its own when to move; its `ITimelineClockInput` does. The timeline tells the input about the transport changes it makes (`play(countIn)`, `pause`, `seek(tick, syncMs)` for the seeks it makes itself, `stop(tick, syncMs)` with the rewind position, `setPlaybackSpeed`) and offers it every message it does not handle itself (`handleMessage`); `rendersAhead` says whether the input decides loop seams and ends itself. The host passes the input in (`init`) and may switch it (`useClockInput`). No reporting code depends on which input drives the timeline.

`MediaClockInput` (a stop is a pause, then a seek) handles `alphasynth.externalTimeUpdate { timeMs }`: the media time goes with the moment it is received (`clock.now()`) into a `MediaClock`, and the timeline follows the clock's line:

- **Playing.** A sync plays the timeline through to the media time (so after an on-time update `timePosition` is exactly the media time) and restarts the ticking; a timeline ahead of the media (it ran on during an unannounced stall) stands still until the media has caught up. A forward or backward seek of the media is a jump. An unchanged media time plays through to the line's prediction while the media is seen moving. Every update reports a position.
- **Between updates** a tick every 50 ms plays the timeline through to `MediaClock.predict(now)` while `MediaClock.isMoving(now)`; once the media stands still (horizon), the ticking stops until the next sync. So positions move every 50 ms between updates, `midiEventsPlayed` arrives without gaps at any update rate, and loop and range ends are detected within 50 ms.
- **Paused.** Every changed media time places the timeline exactly there, without events (a seek when the clock classifies it as one), so scrubbing a paused video works. No ticks run.
- **Seeks of the timeline** re-anchor the clock at their target and are sent to the media as `externalSeek`.
- **The line** is published through `PlaybackTimelineOutput.publishMediaLine` whenever it changes: at every update that changes it, at play, pause, seeks and speed changes, and at the tick that finds the media standing still.

### The played-frame clock input (`PlayedFramesClockInput`)

Every transport change becomes one `alphasynth.transport` command with a generation number, speed changes go as `setPlaybackSpeed`, and `played` reports of older generations are dropped (see *Worker Protocol*). The renderer renders ahead, so it decides what needs rendering before the listener gets there and the timeline follows its reports (`rendersAhead`):
- **Song.** The timeline plays through to the reported sample with its events (`followSample`) and reports the position on periodic reports, with the renderer's formula.
- **Loop seams.** A report naming new seams makes the timeline report the remaining events of the old pass up to `seamEndSample`, `finished`, then continue at the loop start without a seek flag (`passLoopSeams`); the renderer keeps the seamless loop audio.
- **End.** The `End` report after the end ramp gives `finished` and the stop at the range start (`endAt`); a position at the song end alone does not finish. The renderer has reset itself after its drain, so the stop command changes nothing audible.
- **Count-in.** The timeline decides whether a play starts with a count-in and says so in the command. While reports name the count-in part it plays its own copy of the count-in (`playCountInTo`) and reports the clicks, but no song position, so the cursor stays at the start; `countInRendered` gives `countInFinished`; the first song report continues from the resume tick. A pause during the count-in settles at the resume tick, a seek restarts the count-in towards the new tick.
- **Pause.** The paused state is reported at once; the renderer fades out over 80 ms and reports the settled position, which the timeline reports as a seek (`settleAt`).
- **Heard time.** The renderer counts frames when its output takes them. An output whose listener hears them later reports that delay to the host as `alphasynth.setOutputLatency` (`WebAudioOutput`: the context's `outputLatency + baseLatency`, the same value it sends its worker), and the host sets it on the input (`outputLatencyMs`). Each report then waits until the host clock has passed its arrival plus the latency, and reports are applied in arrival order (a later report never waits less than an earlier one), so positions, `midiEventsPlayed`, loop seams, the end, the count-in and the settled pause position are reported when heard, and a growing latency holds the position instead of moving it back. While reports wait, the input ticks every 10 ms (`HeardTickIntervalMs`). Transport commands report their target at once and drop the waiting reports (they belong to an older generation). The .NET and Android sinks count audible frames (`SynthAudioSink` output latency) and send no latency, and a host without a clock (the deprecated `AlphaSynth`) applies every report at once.
- **Speed.** The timeline reports its last position anew with the new speed; the renderer rebases its frame-to-sample mapping without a flush.
- **Song load.** The host routes the song to the timeline first, so a playing timeline's stop reaches the renderer before the song.

### The media clock (`MediaClock`)

`MediaClock` turns pairs of media time and observation moment into a line: "the media was at time m at moment t and advances r ms per ms". Platform-free; moments come from the caller.

- **Classification.** Each media time is compared with the prediction for the moment it was observed. Equal to the previous time, or less than 1 ms before it (media round their time; an audio element reported a seek to 70000.0227 ms as 70000.022): `Unchanged`. Earlier than the previous time by 1 ms or more: `BackwardSeek`. Beyond the prediction by more than the tolerance: `ForwardSeek`. Anything else is a `Sync`, also when it arrives late or carries a stale value (a late update agrees with the prediction for its moment, so no update rate turns playback into seeks). The prediction used here stops at the horizon; after play or a seek, before the media has advanced, it assumes the media started at the requested rate.
- **Line.** A sync anchors the line on the observations of the last 3 s (the mean of the window projected along the rate). The rate starts at the requested playback speed and is measured from the media's own progress once the window spans 250 ms (bounded to ¼…4× the speed), so a media ignoring the requested speed is still followed. The measured rate survives seeks and restarts at a speed change. Seeks requested by the player (`seek`) anchor the line at their target.
- **Speed change.** `setSpeed` restarts the line at its prediction with the new speed as rate and a new line id. A media may play on at its old rate for a moment (an audio element in Chromium for 150 to 250 ms), so for 250 ms (`SpeedSettleMs`) the line follows the latest media time at the new speed; the first media time after that starts the rate window afresh, and if it lies 20 ms (`SpeedResyncMs`) or more from the line the speed change started, the line gets a new id, so a follower restarts where the media is instead of closing the gap at 3 %. A media changing its rate at once keeps the line of the change; a media ignoring the requested speed has its rate measured from 500 ms after the change.
- **Moving.** After play, a seek or a stall the line moves once the media advances at 0.65 of the line's rate or faster (`MinStartRateFraction`) over a step of at least 2 ms of clock or media time (`MinStartStepMs`; a shorter step is measured together with the next: an element reporting twice within a millisecond moved 0.2 ms in 0.2 ms), or has advanced 250 ms in all. A media starting its output may first report a few milliseconds at about half its rate (an audio element in Chromium: 4 ms within 8 ms, 22 ms within 44 ms) and then stand still for up to 300 ms; until it advances at its rate the line stays at its latest time with its rate unchanged, so start-up progress neither puts the line ahead of the media nor enters the measured rate. `isMoving(t)` turns false when the media has not changed for the horizon. Tolerance and horizon are one quantity: twice the median of the last eight intervals between media changes, at least 250 ms of media time (the horizon is that divided by the rate), so a follower that ran on during a stall is never further ahead than the tolerance. The gap of a stall counts as an interval as well, so a media reporting less often than every 250 ms is learned after its first reports, while the median keeps one stall from widening the horizon; a stall clears the rate window.
- **Prediction.** `predict(t)` is the plain line, without the horizon. `line(t)` exposes it as the `@record` `MediaLine` (line id, anchor media time and moment, rate, moving, playing); the line id changes with every seek and speed change, and once more when a media settles away from the line of a speed change.

### The host and its renderer (`TimelinePlayerOutput`)

`TimelinePlayerOutput` (`player/TimelinePlayerOutput.ts`) hosts a player's timeline in the calling thread and runs it to completion on an `InProcessWorkQueue`. It is constructed with `hasMedia` (fixed), the sample rate, the platform clock, the renderer factory (the platform's ordinary synthesis output, `ISynthPlayerOutputFactory.createAudioOutput`: a worker and audio worklet on the web, a thread and audio device on .NET and Android, spoken to directly in the worker protocol) and the initial synthesizer switch (`SynthPlayerFactory.isSynthesizerEnabledByMode`: `EnabledSynthesizer`, `EnabledBackingTrackWithSynthesizer`, `EnabledExternalMediaWithSynthesizer`). Three queued `@internal` calls change the facts: `setSynthesizerEnabled`, `setMediaAttached` (alphaTab's `isMediaEnabled`) and `setMediaPresent` (a backing track with audio, an external media handler set). One routine (`_selectClock`) applies the clock rule at start, at each change of a fact, at the renderer's `bankLoaded`/`bankRemoved` and after a count-in of the platform clock:
1. A present, attached media drives the time (`MediaClockInput`); a renderer playing the song follows its line.
2. An attached media drives it while the synthesizer is off, also while none is present: the position moves only with media times.
3. A renderer playing the song and holding a sound font drives it with its played frames (`PlayedFramesClockInput`), on its own transport along the sync points, with seamless loops and the count-in.
4. Otherwise the platform clock (`WallClockInput`); without a platform clock (the deprecated `AlphaSynth`) the renderer's played frames.

A change of input keeps the position, the play state and the time axis. The input left is paused; a media taking over is sent to the position (`externalSeek`) and played while the timeline plays; a renderer taking over gets `alphasynth.followTransport` (when it followed a line), the speed, a seek and a play without count-in. A count-in of the platform clock in progress ends first. The timeline's count-in volume is 0 while a media drives it. The adapter has one player in every mode.

**Routing.** Transport, song position, sync points, media times, the played-events filter and the speed go to the timeline, whose replies alone reach the adapter. Mixer messages (volumes, mute, solo, transposition, metronome, count-in, master volume, reverb, chorus, interpolation, tuning, bank select mode, port count, channel reset, log level) and one-shots go to the renderer when it exists; the last mixer message of each kind (per channel where it has one) is kept, a channel reset drops the kept mute, solo and transposition. Sound fonts go to both: the timeline validates and keeps the bytes and answers the adapter, the renderer gets a copy; while the synthesizer plays the song, the timeline's `bankLoaded` reaches the adapter once the renderer has loaded the sound font too. The renderer numbers its banks from its own counter (`Sf2SoundBank`'s static id, process-wide on .NET and Android, per worker on the web), so the host maps the timeline's bank ids to the renderer's, filled from the renderer's `bankInfo` replies in load order, and translates removals. All renderer replies are queued like other work and consumed by the host.

**Lifecycle.** A renderer created late or again first gets the kept mixer state, then the kept sound fonts, so it sounds like one that existed from the start.
- With the synthesizer off the first one-shot while sound fonts are kept creates the renderer, and `releaseOneShot` (`releaseOneTimeSynthesizer`, the idle timeout) destroys it with its thread or worker, device and parsed sound fonts. Without kept sound fonts a one-shot logs one warning and creates nothing. The renderer never gets the song.
- With the synthesizer on, a media player's first kept sound font creates the renderer (a player without media creates it at construction); it gets the kept mixer state and sound fonts, the song, the backing-track duration, the sync points and, while a media drives the time, every media line the timeline publishes. `releaseOneShot` reaches it as a message and releases only its one-shot synthesizer. Without a sound font the media plays alone; readiness does not wait for one. Switching the synthesizer off pauses the renderer's transport; it is kept for one-shots.

**Without a media** (no media present or the media detached, synthesizer on). The renderer plays the song on its own transport along the sync points (`SyncPointClock`, shared with `AudioExporterCore`), so the song keeps the timing of the recording; its played frames, samples of the time axis, move the timeline through `PlayedFramesClockInput`. Media times are ignored meanwhile. A media becoming present or attached takes the timeline over at its position (rule 1); a media present but paused or buffering holds the timeline.

`activate()` (the user's gesture on the web) and the output device chosen through the API (`SynthPlayerAdapter.setSynthesizerOutputDevice`, called by `AlphaTabApiBase.setOutputDevice` for every media player) apply to the renderer, also to one created later. Audio export never uses a media host: an exporter of a media player renders on a silent output of its own.

**A player without media.** Created with the synthesizer enabled, the host creates its renderer at construction. The timeline starts when the renderer reports `ready` and uses the renderer's sample rate (on the web the audio context's, known only once the context exists); everything the player sends earlier waits in the host's queue, so `ready` keeps meaning that the synthesis thread and output have started. Once the renderer holds a sound font, the timeline is moved by a `PlayedFramesClockInput`; song, playback range, loop flag, count-in volume and events filter reach both, the renderer first. alphaTab's `createPlayer` passes the platform clock too (`ISynthPlayerOutputFactory.createClock`); the deprecated `AlphaSynth` builds the host without a clock, with `InProcessSynthPlayerOutput` on its `SynthOutputAudioSink` as renderer, so it is the same pipeline in the calling thread and its position moves by the frames the caller's `ISynthOutput` reports. alphasynth's web `AudioEngine` runs its player on this host with a `WebAudioOutput` as renderer.

**Without a sound font.** With the synthesizer on and a platform clock, a `WallClockInput` moves the timeline while the renderer holds no sound font (the host tracks the bank ids of the renderer's `bankInfo` and `bankRemoved` replies). Playing, it plays the timeline through every 50 ms to the media time elapsed on `clock.now()` times the playback speed (`playTo`), so positions, `midiEventsPlayed`, loop, range end and song end behave as with a media clock; a play with a count-in plays the timeline's count-in for its length with its clicks, then reports `countInFinished`. The renderer gets no transport command and renders nothing, so a silent player moves also while the audio context is suspended or the device does not start. `ready`, `readyForPlayback` and `isReadyForPlayback` keep their meaning (song and sound font loaded). When the renderer reports its first loaded sound font, the switch is queued behind the forwarded `bankLoaded`, so the mixer messages the player sends in reaction (the API's channel volumes on `readyForPlayback`) reach the renderer first; then the renderer gets the speed and, when the timeline played or moved meanwhile, a seek to the timeline's tick, and for a playing timeline, which keeps its state, a play without count-in. The position holds until the renderer's first `played` report and never moves back, because `followSample` only plays forward. A count-in of the platform clock in progress ends before the switch. Removing the last sound font pauses a playing renderer and gives the timeline back to the platform clock at its position. The adapter pauses for `loadSoundFont` only while a sound font is loaded, in every mode, so the first one joins a playback in progress. Without a platform clock (the deprecated `AlphaSynth`) the renderer renders silence and its played frames move the timeline, as in 1.9.

### Following a media line (`MediaLineFollower`)

A `SynthWorkerHandler` that has received a media line renders the song together with the media until `alphasynth.followTransport` returns it, faded out and idle at its position, to its own transport; the first line kills its voices and flushes the output. Its transport is the media line: transport commands are ignored, playback range, loop flag and speed are stored for the own transport, the count-in is skipped, note-ons and the metronome sound. It sends no `played` reports; `stateChanged` follows the line's playing flag, because `WebAudioOutput` suspends a context it owns 250 ms after the handler reports that it does not play. Without the optional `clock` property (`ISynthClock`, set by the host: `SynthWorkerHost` on `performance.timeOrigin + performance.now()`, the clock the page observes media times on; the .NET and Android thread hosts on `Stopwatch` and `System.nanoTime()`, the clocks of their player clocks) the handler does not follow a line.

For each block the render loop asks the `MediaLineFollower`:
- **Heard at.** The listener hears the block at `now + buffered + outputLatency`: the frames rendered after those the output reported as played, plus `alphasynth.setOutputLatency`. On the web `WebAudioOutput` sends the context's `outputLatency + baseLatency` (plus one buffer of a ScriptProcessor) when the context runs and whenever it changes by a millisecond, to its worker and to its host (see *The played-frame clock input → Heard time*); Chromium reads `outputLatency` 0 for a moment after a resume, so a 0 after a non-zero value is replaced by the last non-zero one; the .NET and Android sinks already report audible frames, so it stays 0 there.
- **Target.** The line's media time for that moment (plain line, `mediaTimeMs + rate × (moment − observedAtMs)`), mapped through the sync points to song time.
- **Tempo.** The block's speed is the song milliseconds per clock millisecond the sync points give for the line's rate at the target, corrected by the difference to the render head over about 1 s and by at most ±3 % (`MediaLineFollower.MaxCorrection`).
- **Restart.** A new line id (seek, speed change, a media settled away from the line of its speed change), a first moving line and a difference above 100 ms drop the buffered audio (3 ms fade) and continue at the song time heard after the output latency; the 200 ms of song before it are rendered and discarded first, so notes begun shortly before sound from where they are.
- **Hold.** Where the sync points keep the song still along the moving line, before the first sync point of a media that starts with a lead-in, the block is rendered without advancing the song, so the song starts with the block heard when the media reaches the song start. Rendering at a speed of 0 instead would move the head through the lead-in at the sequencer's lowest speed (`MinPlaybackSpeed`).
- **Wait.** While the line is paused or not moving (a stall past the media clock's horizon), the handler fades out what is buffered (80 ms) and renders nothing until the line moves again, then restarts in sync.

The first decision of a burst is taken also with a full buffer, so a new line or a pause acts at once. The follower and the loop allocate nothing. A loop restart is not seamless: the timeline seeks, its new line waits for the media to arrive at the loop start. In the model of the playback sync design (60 s per case, 500 ms buffer, 40 ms latency, reports in steps of 1024 frames) and in the follower's tests the audible error stays within 6 ms RMS and below 20 ms at 50 to 500 ms update intervals, with jitter, drifting clocks and a media ignoring the requested speed.

### Sync points

Without sync points the media time is the song time (`MidiSequencer.syncTimeToTick(ms)` feeds the `TickSampleConverter` directly; also after `updateSyncPoints([])`). With a `BackingTrackSyncPoint[]` table (`SynthPlayer.updateSyncPoints(points)`), the sequencer maps media time to song time through `SyncPointMath`, a piecewise-linear interpolation. For a media time `t`:

- Before the first anchor: linearly from `(0, 0)` to the first sync point, so the mapping is continuous at the origin without an explicit `(0, 0)` anchor.
- Between adjacent anchors `(syncA, synthA)` and `(syncB, synthB)`: `synthT = synthA + (t - syncA) / (syncB - syncA) × (synthB - synthA)`.
- Past the last anchor: linearly to the tail boundary `(backingTrackDurationMs, songEndMs)` when `setBackingTrackDuration` was provided, otherwise along the last segment's slope.

Sync points are sorted by `synthTick` on installation, so hosts can supply them in any order. `synthTimeToSyncTimeMs` is the inverse (used for `externalSeek`). Positions carry `originalTempo` (the MIDI tempo at the tick) and `modifiedTempo` (the `syncBpm` of the sync-point segment, the MIDI tempo without sync points, times the playback speed) for alphaTab's cursor speed. Installing new sync points while playing reports the position anew (as a seek) with the new mapping (alphaTab `BackingTrackPlayer.updateSyncPoints` re-assigns `tickPosition`). The 7-field record (`synthTick`, `synthTime`, `synthBpm`, `syncTime`, `syncBpm`, `masterBarIndex`, `masterBarOccurence`) matches alphaTab's on-the-wire shape; the interpolation reads `syncTime` and `synthTime`, the reported tempo `syncBpm`, and the bar fields pass through unchanged.

### Time axes and seek paths

Four time axes meet in a player; every value belongs to exactly one of them.

| Axis | Unit | Values on it |
|---|---|---|
| Song tick | MIDI ticks of the generated song | `tickPosition` (API, `IAlphaSynth`, `SynthPlayer`), `PositionChangedEventArgs.currentTick`/`endTick`, playback range, beat ticks of the cursor and of `MidiTickLookup`, `alphasynth.seek { tick }`, `alphasynth.transport { tick }` |
| Song time | ms at the score tempo, divided by the playback speed | `timePosition`, `PositionChangedEventArgs.currentTime`/`endTime`, `alphasynth.seekTime { timeMs }`, `BackingTrackSyncPoint.synthTime` |
| Media time (time axis) | ms of the sync points' `syncTime`; without sync points equal to song time | `IBackingTrackSynthOutput.timeUpdate`/`seekTo`, `IExternalMediaSynthOutput.updatePosition`, `IExternalMediaHandler.seekTo`, `backingTrackDuration`, `alphasynth.externalTimeUpdate`/`externalSeek`, `MediaLine.mediaTimeMs`, the timeline's `positionSyncMs`, the wall clock's elapsed time |
| Renderer samples | frames at the renderer's rate on the time axis (axis ms × rate / 1000) | `alphasynth.played { sample, seamEndSample }`; `PlayedFramesClockInput` converts them to the timeline's song samples through the sync points |

`timePosition` and `endTime` stay song time in every mode, also while a media or the sync points drive the timeline; only the tick progression, the audio, the played events and the metronome follow the time axis.

**Seeks from alphaTab** (all reach `PlaybackTimeline` as a tick or a song time; the timeline converts a song time to its tick with the score's tempo map, then seeks the clock input with the tick and the media time the sync points give for it, `positionSyncMs`):

| Path | Axis in | How it reaches the media and the synthesizer |
|---|---|---|
| Beat click, `api.tickPosition`, playback-range selection (`seekToStart`) | song tick (API tick + `midiTickShift`) | `SynthPlayerAdapter.tickPosition` → `alphasynth.seek` → timeline |
| `api.timePosition`, `api.player.timePosition` | song time | `alphasynth.seekTime` → timeline (tick from the score tempo) |
| Pause snap to the beat start (`AlphaTabApiBase._onPlayerStateChanged`) | song tick | as `api.tickPosition` |
| Loop restart, playback-range start at play, stop rewind | song tick | decided by the timeline itself (with the played-frames input the renderer decides seamless loop seams and reports them) |
| New sync points with a media (`updateSyncPoints`) | song tick | the adapter re-seeks the current tick, so the media moves to the tick's time on the new axis |

The clock input then carries the seek out: `MediaClockInput` re-anchors the `MediaClock` at the media time and sends `alphasynth.externalSeek { timeMs }`, which the adapter passes to `IBackingTrackSynthOutput.seekTo` or, through `ExternalMediaSynthOutput`, to `IExternalMediaHandler.seekTo`, while the media is attached (a detached media gets none, a handler not yet set drops it); a renderer following the media gets the new `MediaLine` anchored at that media time and maps it through the sync points to its song time. `PlayedFramesClockInput` sends `alphasynth.transport { seek, tick }`; the renderer renders on from the tick along the sync points. `WallClockInput` re-anchors its elapsed time at the media time.

**Seeks from the media.** A backing track reports media time with every `timeupdate` and `seeked` event (web audio element) or from its polling timer (NAudio, Android `MediaPlayer`); external media reports it through `IExternalMediaSynthOutput.updatePosition`. The adapter forwards it as `alphasynth.externalTimeUpdate` while the media is attached and ignores it otherwise. `MediaClock` classifies it against its prediction (see *The media clock*): a `BackwardSeek` or `ForwardSeek` moves the timeline to the tick the sync points map the media time to and reports a position with `isSeek`; the new line reaches a following renderer, which restarts there. While paused, every changed media time places the timeline at its tick.

**Attaching and detaching.** `isMediaEnabled = false` pauses the media and hands the timeline to the synthesizer's played frames or the wall clock at its tick; seeks then move only the timeline and the synthesizer. `isMediaEnabled = true` (and setting an external media handler, or a backing track appearing) sends the media `externalSeek` to the media time of the current tick and plays it when the player plays; the timeline takes the media clock without a seek of its own, so the position does not jump.

### Protocol (media modes)

- `alphasynth.externalTimeUpdate { timeMs }` (player → timeline) — the media time.
- `alphasynth.setBackingTrackDuration { durationMs }` (player → timeline and renderer) — tail boundary of the sync-point map.
- `alphasynth.updateSyncPoints { syncPoints }` (player → timeline and renderer) — installs or replaces the sync-point table.
- `alphasynth.mediaLine { line }` (host → renderer) — the `MediaLine` a handler follows; sent when a media takes the time over and whenever the timeline publishes one.
- `alphasynth.followTransport` (host → renderer) — returns a handler following lines to its own transport.
- `alphasynth.setOutputLatency { latencyMs }` (`WebAudioOutput` → its worker and its host) — the delay between frames reported as played and the listener hearing them.

Timeline → player: `alphasynth.externalSeek { timeMs }`, the media time to seek to after a move of the player.

---

## Enumerations (`packages/alphasynth/src/core/core/SynthTypes.ts`)

- **`GeneratorType`** — 61 slots per SF2 §8.1.3 (0 = `StartAddrsOffset` … 60 = `EndOper`)
- **`LoopMode`** — `NoLoop = 0`, `Loop = 1`, `LoopUntilRelease = 3`
- **`EnvelopePhase`** — `Delay | Attack | Hold | Decay | Sustain | Release | Done`
- **`InterpolationMode`** — `None = 0` (nearest), `Linear = 1` (default), `Cubic = 2` (4-point Catmull-Rom)
- **`SampleLinkType`** — `MonoSample`, `RightSample`, `LeftSample`, `LinkedSample` (and ROM variants)
- **`TransformType`** — `Linear = 0`, `AbsoluteValue = 2`
- **`SoundBankFormat`** — `Sf2 = 0`, `Sf3 = 1`

---

## SF2 Parsing & Region Resolution

### RIFF Parser (`Sf2Reader`)

`Sf2Reader` performs a synchronous, single-pass parse of the entire SF2/SF3 `ArrayBuffer` into a raw hydra (`RawSf2Data`). SF3 is detected from the `sfSampleType` compressed flag (bit 4) of the sample headers; a version-3 file without per-sample flags whose pool starts with `OggS` counts as fully compressed, and a version-2 file whose first sample points happen to spell `OggS` stays SF2. Uncompressed samples inside an SF3 read the PCM pool like SF2. The `sm24` chunk is kept (`RawSf2Data.sm24Data`) only for `ifil` ≥ 2.04, SF2, and a size covering every `smpl` point; the bank then reads samples through `Sf2SampleData24` (`smpl + sm24 / 256`, still on the 16-bit scale) and otherwise keeps the plain 16-bit `Sf2SampleData`. `Sf2Reader.validate` (called by `Sf2SoundBank.load`) rejects structurally unsound files with a descriptive `Error` (SF2 §3.3): missing `ifil`/mandatory hydra chunks, record-size remainders, fewer than two `phdr`/`inst` records, non-monotonic or out-of-range bag/generator/modulator indices, `sampleID` at or beyond the terminal `shdr`. The hydra structs (`RawPresetHeader`, `RawBag`, `RawModulator`, `RawGenerator`, `RawSampleHeader`, `RawInstrumentHeader`) are minimal data classes with no business logic.

### Region Resolver (`Sf2RegionResolver`)

Converts raw hydra data into flat, resolved `Sf2Region` arrays per preset (SF2 §8.5 merge rules):

1. **Generator merge order**: defaults → instrument global zone → instrument local zone → preset zone (additive offset). A generator of the local preset zone replaces the same generator of the global preset zone, the two are not summed (SF2 §9.4, as FluidSynth).
2. **Modulator merge**: see "Modulator Evaluation" below — invalid modulators dropped, instrument modulators replace identical defaults (matched by the (srcOper, destOper, amtSrcOper) triple; the transform is not part of the identity, as FluidSynth `fluid_mod.c:750-757`), preset modulators de-duplicated and added on top, linked chains appended.
3. **Zone structure** (SF2 §7.3-§7.9): a `keyRange` that is not the first generator and a `velRange` that is neither first nor directly after `keyRange` are ignored; generators after `Instrument`/`SampleID` are ignored; only the first zone may be global, later zones without the terminal generator are dropped; presets without zones are ignored; of presets with identical bank/program the first wins.
3a. **Samples and stereo**: one region per instrument zone. Left and right zones of a stereo pair are voiced independently from their own `shdr` and generators (pan, key range, tuning come from the font, as FluidSynth); nothing is synthesised from `wSampleLink`. Samples with the ROM bit (15) or unknown `sfSampleType` flags are skipped. Root key: `OverridingRootKey`, else `byOriginalPitch`, where 128-255 mean 60.
4. **Key/velocity ranges**: stored as `[lo, hi]` pairs on each region; used by `Sf2Preset.findRegions` for O(n) linear scan.
5. **Sample bounds** (`Sf2Region.resolveBounds`, the one rule for SF2 and SF3): the region keeps the sample's own range `[dataStart, dataEnd]` (`dwStart`/`dwEnd`, the last readable pool index for a sample without guard points) and adds the address offset generators (gens 0–4, 12, 45, 50) to the header points. Start and end are clamped to the sample range with start ≤ end; loop start and end are clamped to the sample range independently of the start and end offsets, with loop start ≤ loop end. A start offset beyond the loop start therefore plays from the offset into the loop end and then loops the sample's loop (GeneralUser GS program 97: start 25000, loop 1488..32943), and a start pushed below `dwStart` (velocity → `startAddrsOffset`, GeneralUser GS program 39) starts at `dwStart` instead of reading the previous sample, as FluidSynth `fluid_rvoice_check_sample_sanity` does. `Oscillator.applyOffsets` clamps the modulated offsets to the same range, and the cubic taps read from the lower of start and loop start up to the higher of end and loop end.

### Bank & Preset Lookup (`SoundBankManager`)

`SoundBankManager` holds a list of loaded `ISoundBank` instances. Lookup precedence: last-loaded bank wins.

**GM fallback chain (melodic):**
1. `(bank, program)` — exact match
2. `(0, program)` — bank 0, same program
3. `(0, 0)` — bank 0, program 0

**Percussion fallback chain (channel 9 or bank 128):**
1. `(128, program)`
2. `(128, 0)`

### SF3 Lazy Decoding

SF3 files store samples as OGG/Vorbis streams instead of raw PCM. Each SF3 region's sample is decoded into a `DecodedSampleData` instance. `Sf2SoundBank.decodeSamplesForPreset` iterates matching regions and decodes each unique sample on demand. If a note-on fires before a required sample is decoded, the voice is silently dropped (no crash, no glitch).

**Incremental decode in the worker.** `alphasynth.decodeSamples` only enqueues requests (the metronome preset first, then the requested presets in order). `SynthWorkerHandler._decodeSlice` then runs once per event-loop turn (`scheduleTimeout`) and works through the queue in order until it has spent `decodePacketsPerSlice` work units (default 48; one unit is one Vorbis audio packet, container parsing costs `VorbisDecodeJob.ContainerCost` and header parsing `SetupCost`, both indivisible), so credit-driven rendering and control messages run between slices. A request with nothing left to decode (SF2 bank, preset already decoded) costs no units and does not end the slice, so such requests drain in one turn. `IOggVorbisDecoder.beginDecode` returns an `IOggVorbisDecodeJob` (`step(budget)`, `isDone`, `result`); `decode` is the one-shot wrapper over the same job (`VorbisDecoder`) and `OggVorbisOneShotJob` adapts decoders that cannot resume. `SampleDecodeRequest.maxPackets` bounds a call; the stream in flight is carried across calls in `resumeJob`/`resumeSample` (one stream at a time, `SoundBankManager` stops at the first bank that reports pending work), so a request resumes in the middle of a stream and `pendingStreams === 0` completes it. `maxStreams` remains as a coarser bound. `handler.pendingDecodeRequests` exposes the queue length. **The worker derives the requests itself.** `DecodeRequestPlanner.fromEvents(events, portCount, bankSelectMode)` (one request per bank/program of a channel that plays a note, banks combined as the synthesizer's bank select mode does; percussion presets restricted to the played keys; a mode change after the MIDI load plans the song again) runs on every `loadMidi`, on every `playOneShot` (when an SF3 bank is loaded), and on `loadBank` when a MIDI is loaded, so SF3 playback needs no host-built request; `SynthPlayer.decodeSamples(requests)` stays available for extra presets and is idempotent (an already decoded stream is not decoded again). The exporter decodes the same planned requests and the metronome key synchronously when it loads the MIDI. Playback started while requests are pending holds rendering (`_awaitingDecode`; position and state events still flow) until the queue drains, matching the synchronous load of FluidSynth and alphaTab; a decode requested during playback does not hold rendering, and notes of presets still decoding are dropped as above. Without a decoder (`new SynthWorkerHandler()`), SF3 banks are rejected at `loadBank` and decode requests are ignored. Measured with `packages/alphasynth-bench/src/node/decode-slices.bench.ts` (desktop Node under load, three runs each): `main-code` (7 presets) slices p50 1.4-1.5 ms, p99 5.8-7.4 ms, max 11.0-13.9 ms, total 0.25 s; `theme-song` (6 presets) p50 1.5 ms, p99 3.5-4.1 ms, max 16.0-17.3 ms, total 0.36-0.37 s; the longest slice is the first one, which spends its full budget while the decoder code is still cold (one slice per run above 10 ms); the handler call itself returns in 0.1 ms. The PCM is bit-identical to the one-shot decode (sha256 over all 1037 FluidR3 SF3 streams unchanged). Lower `decodePacketsPerSlice` on slow devices; every slice costs one event-loop turn.

`SoundBankManager.decodeSamples` is the decode-prefetch entry point used by `AudioExporterCore` and `SynthWorkerHandler`, both with the requests `DecodeRequestPlanner.fromEvents` derives from the notes, key shifts and program overrides. It resolves the requested `(bank, program)` through `findPreset` BEFORE broadcasting to each loaded bank, so the prefetch covers whichever preset the matching GM fallback would actually select at `noteOn` — not the literal pair the caller asked for. Without this resolution step, a MIDI file requesting a preset absent from the sound bank (e.g. `(1, 80)` with an SF3 that only has `(0, 80)`) would decode nothing, the runtime fallback to `(0, 80)` would return a preset whose samples are still un-decoded, and every affected note would silently drop at the `isReady()` gate.

`DecodedSampleData.setData()` allocates 4 extra samples beyond the decoded length (zero-padded). This prevents NaN poisoning: the oscillator's Catmull-Rom interpolation reads up to `sampleEnd + 2`, and without padding, out-of-bounds reads return `undefined` → NaN → permanent silence via poisoned reverb/chorus delay lines.

Differences from SF2 sample addressing in SF3:
- Sample offsets are in bytes (not 16-bit words).
- Loop points are 0-based relative to the sample start (not absolute pool positions).

After decoding, `decodeSamplesForPreset` resolves the region with `resolveBounds(0, decodedLength, startLoop, endLoop)`, so an SF3 region plays the same points as the same sample stored as SF2 PCM (pinned by `test/core/sample-bounds.test.ts`, SPEC-1003). A loop end past the decoded length (GeneralUser GS "Orchestra Hit-2xt": loop end 5102 of 5101 points, the sample FluidSynth reports as "invalid sample loops were sanitized" for every GeneralUser SF3) is clamped to the decoded length like any SF2 loop end past `dwEnd`.

### OGG/Vorbis Decoder (`src/audio/ogg/`)

A from-scratch Vorbis I decoder implementing the [Vorbis I specification](https://xiph.org/vorbis/doc/Vorbis_I_spec.html). Each decode is self-contained: it parses the OGG container, processes three Vorbis header packets, then decodes all audio packets into 16-bit signed PCM. `VorbisDecoder.beginDecode()` returns the resumable `VorbisDecodeJob` (the state machine and all decode logic); `decode()` steps one to completion.

**Pipeline per audio packet:**

```
bitstream → mode/window flags
         → floor decode (piecewise-linear spectral envelope via Floor1)
         → residue decode (spectral detail via partition cascade)
         → floor × residue = spectrum (in place in the residue vector)
         → IMDCT (frequency → time domain)
         → windowing, overlap-add with the previous packet, float → Int16 PCM (one pass)
```

**Key components:**

| File | Spec section | Responsibility |
|------|-------------|----------------|
| `OggReader` | Appendix A | OGG page demuxing, CRC-32 verification, packet reassembly (in place; only page-spanning packets are copied) |
| `VorbisBitReader` | §2 | LSB-first bit extraction with 24-bit accumulator |
| `VorbisCodebook` | §3 | Huffman decode (fast table of up to 10 index bits + overflow list), VQ vector lookup |
| `VorbisFloor1` | §7.2 | Amplitude curve: delta-encoded control points → inverse dB table |
| `VorbisResidue` | §8.6 | Partition cascade with interleaved classification/data passes |
| `VorbisMdct` | — | Inverse MDCT, the split-radix factorisation of stb_vorbis in three passes |
| `VorbisLookupTables` | §4.3, §9.2 | Window ramps, floor inverse dB table, OGG CRC table |

**Implementation notes:**
- Huffman codewords are assigned in entry-index order per spec §3.2.1 (not length-sorted canonical order), in one pass that writes each codeword, kept LSB-first like the bit stream, straight into the fast table or the overflow list; the overflow list is ordered by length with a counting sort. Lookup type 1 VQ vectors are built from the dequantised multiplicands with a per-dimension digit counter, only for entries that have a codeword.
- Every stream of an SF3 bank carries its own setup header, so setup cost is paid per stream. The scratch arrays of codebook parsing (codeword lengths, per-length counts, free codewords, multiplicands) belong to the decode job and are reused for each of its codebooks; a codebook keeps only its fast table, overflow list and VQ table.
- The window (spec §4.3.1) is not materialised: each decode job builds the rising ramps of half the short and half the long block size once, and the overlap-add multiplies by the left ramp, by 1 in the flat part and by the right ramp reversed.
- The overlap-add tracks packet start/valid/total indices matching the spec §4.3.1 window boundaries.
- Floor1 `_renderFloor` must update `lx`/`ly` before breaking out of the segment loop, otherwise the flat fill overwrites the last Bresenham segment.
- Floor1 `decode()` writes into a buffer of the calling channel: the same floor instance can serve several channels.
- **No allocation per packet.** The bit reader, the floor, residue, time-domain and overlap buffers and the residue's classification and type-2 scratch are allocated by the setup phase, sized from `blocksize1` and the channel count; residue VQ vectors are added straight from the codebook's table (`addVQRange`, one call per partition).
- **IMDCT on a buffer of N/2 floats:** one pass for the pre-twiddle fused with the first butterfly level (stb_vorbis steps 0–2), the generic butterfly levels in pairs as radix-4 passes, the last three levels as one pass (`_step3InnerSLoopLd654`), and the bit-reverse permutation fused with the C and B post-twiddles (steps 4–8), which writes the output. Fused stages round their intermediate values with `Math.fround` exactly where the step-by-step formulation stores to a `Float32Array`; together with the transpiler's double arithmetic on all targets this keeps the PCM bit-identical across the factorisations and across TypeScript, C# and Kotlin. Window, overlap-add and PCM conversion run only over the samples a packet emits or keeps for the next one; a muted channel skips the IMDCT, and so does every channel that is not emitted.
- **Bit-exactness check:** `npm run check:vorbis-pcm -w packages/alphasynth-bench` hashes the PCM of every stream of `FluidR3Mono_GM.sf3`, `default.sf3` and the website's `GeneralUser-GS.v2.0.3.sf3` against recorded values. Measured against the decoder before these changes (default.sf3, audio packets only, warm, best of runs): Node 609 → 376 ms, .NET 852 → 441 ms, JVM 417 → 265 ms; the audio packets of the .NET build allocated 347 MB before and allocate nothing now.
- Ordered codebook parsing reads the 5-bit initial codeword length per spec §3.2.1 (`readBits(5) + 1`).
- The decoder is synchronous and runs off the audio thread; results are cached in `DecodedSampleData`. Per-sample transient allocation is dominated by the codebook decode tables; the fast table index width is capped at 10 bits (as in stb_vorbis): a 12-bit table costs 16 KB per codebook and a typical sample holds ~35 codebooks, while the codewords longer than 10 bits stay rare (1–2 % of the decoded scalars of the three test banks).
- SF2 banks keep the whole file resident: `Sf2SampleData` views the `smpl` chunk without copying, and `smpl` is ~100% of a typical file, so copying the pool would not reduce resident memory. SF3 keeps the compressed file (FluidR3Mono_GM.sf3: 13.9 MB) plus decoded PCM for the presets requested.

---

## Synthesis Pipeline

### Per-Block Rendering (`Synthesizer.synthesize`)

```
for each 64-sample block:
  zero scratch L/R and send buffers
  for each active voice:
    voice.processBlock()        ← updateParameters (control rate), then the stages below
    if voice is done → return to pool
  sanitize send buses, effects chain processes scratch L/R
  interleave scratch into output buffer × OutputGain × master volume, applying master-gain ramp sample-by-sample
```

#### Master-Gain Ramp

`Synthesizer` maintains a linear gain ramp state machine (`_masterGain`, `_masterGainStep`, `_masterGainSamplesLeft`) that is applied during the interleave step. The API is:

- `startMasterRamp(target, durationSamples)` — begin a ramp from the current gain to `target` over `durationSamples` samples; `durationSamples = 0` snaps immediately.
- `isMasterRampComplete` — true when the ramp has reached its target (safe to pause the sequencer).

The ramp is used by `SynthWorkerHandler` in several `GenerationPhase` transitions:

**Pause** (`PauseFade` phase) does not use the master ramp: generation stops, the sink is flushed with an 80 ms consumer-side fade, and when the output reports the frames played through the fade the handler calls `resetForSeek()` then `seek(tick, synth)` to that position (what was actually heard, not the generation position ahead in the sink). The `seek(tick, synth)` form replays past CC / program / pitch-bend / SysEx events so the channel state is preserved across pause-resume (see "Seek Reset" below).

**End-of-song** (`FinishRamp` → `FinishDrain`): when the sequencer finishes or a range boundary is reached, ramp to 0 → when complete, transition to `FinishDrain` — commit the last chunk, stop generating but do NOT flush. The output drains the remaining ramp audio. When `onSamplesPlayed` reports all frames consumed, `_handlePlaybackFinished` fires.

**Loop** (stays in `Playing`): when `_loopEnabled` and the sequencer finishes, the render loop applies a micro fade-out (64 samples ≈ 1.5ms) to the last block, then seamlessly loops — no flush, no master ramp, no phase change.

**Play**: snap to 1.0 immediately (duration 0).

A changed master volume glides from its last value to the new one over one block; the first block after a reset starts at the set volume. Without a ramp or glide in progress the block is multiplied by one constant gain (output gain × master volume × ramp level).

### Voice DSP (`Voice.processBlock`)

Once per call: `updateParameters` (modulators and the derived block parameters are recomputed only after `Channel.modulationVersion`, the key/velocity overrides or `isPercussion` changed; `mixVolume` is read every call); filter coefficients from `_filterFc` + mod-env/mod-LFO snapshots of the previous block end (recomputed only when cutoff or Q changed); linear ramp of the base gain (`_initialAttCB × _mixVolume`) from the previous call's value; when portamento is idle and the vibrato-LFO, mod-LFO and mod-env pitch depths are 0, one pitch for the whole call.

The samples are then rendered in chunks of at most `ControlBlockSize`. Envelopes, LFOs and pitch run **stage by stage**, each stage writing a whole chunk into `VoiceRenderBuffers` (one instance shared by all voices of a `VoicePool`); oscillator (linear mode), filter and mix then run in **one loop** (`Voice._mixChunk`, on the oscillator's and filter's state) so that the filter's latency-bound recursion overlaps the sample reads and bus writes. The samples are identical to running the stages one after another:
1. **Envelopes / LFOs.** The volume envelope is rendered per sample (`Envelope.renderBlock`: in-phase runs in tight loops, constant stretches as fills, only the phase-transition sample through `process()`). The mod envelope and the two LFOs are rendered per sample only when a per-sample destination uses them (pitch depth ≠ 0, or mod-LFO tremolo); otherwise `advance(n)` steps them in closed form and only the block-boundary values are read (filter cutoff).
2. **Pitch** (modulated voices only): base + portamento + bend + vibrato/mod-LFO/mod-env terms per sample into `VoiceRenderBuffers.pitch`.
3. **Oscillator** advances the playhead by `increment` (fractional), computed once per chunk or per sample from the pitch buffer (per-sample increments into `VoiceRenderBuffers.increment` ahead of the loop). Linear interpolation runs inside the mix loop; cubic and nearest render the chunk into `VoiceRenderBuffers.samples` first (`Oscillator.render`: cubic on locals, sample-identical to `nextSample`; nearest delegates to `nextSample`); `Oscillator.render` also advances silent-mode voices. The mode is a host setting (`ISynthesizer.setInterpolationMode`, `SynthPlayer.setInterpolationMode` → `alphasynth.setInterpolationMode`): `Synthesizer` hands it to every voice it starts (sounding voices keep theirs; it survives `reset`). Default `Linear`; measured on the 64-voice bench scene `Cubic` costs about +40 % of the block time (RTF 0.034 → 0.048) and lowers the sine-sweep interpolation spur from -50.7 to -54.9 dB (FluidSynth 4th order -54.5), so hosts opt in. Handles loop boundaries for `Loop` and `LoopUntilRelease` modes (gen 54 uses its two LS bits); while looping, the interpolation partner of the last point before `loopEnd` is `loopStart` (cubic: taps at or beyond `loopEnd` wrap, the tap before `loopStart` wraps after the first pass). A loop shorter than two points plays unlooped. For `LoopUntilRelease`, `isLooping` is cleared on release; playback continues to the natural end.
4. **BiQuad filter** (as `BiQuadFilter.processBlock`) filters each sample inside the mix loop. The transfer function is the Audio EQ Cookbook low-pass; the structure is a trapezoidal state-variable filter (Simper 2013), whose zero-input step is a contraction of its two integrator states for every cutoff and Q, so cutoff or resonance jumps between blocks (CC74/CC71 storms at Q up to 96 dB) cannot pump energy into the states. A direct-form biquad (TDF2, FluidSynth's DF2) diverges under such jumps from Q ≈ 30 dB although every coefficient set is stable; with fixed coefficients both structures agree to 1e-12. Auto-bypass when cutoff ≥ 0.45 × sample rate and Q ≤ 0: the input passes unchanged while the states keep running with the cutoff clamped to 0.45 × sample rate, so that the filter can start inside a sound without a step (a resonant filter clamps its cutoff in the same way and stays audible). Coefficients are recomputed at block rate when cutoff or resonance changed, with exact `Math.tan` of π·fc/fs (no table quantisation), a 5 Hz cutoff floor (FluidSynth `fluid_iir_filter_impl.cpp:338`), and Q = 10^((cB/10 − 3.01)/20) (FluidSynth `fluid_iir_filter.c:62-93`): 0 cB is a Butterworth without hump, requests up to 960 cB resolve peaks of ≈ 93 dB. For Q > 0 the input is scaled by 10^(−Q_dB/40) so the DC gain is −Q/2 dB (SF2 §8.1.3 gen 9: 100 cB → −5 dB) and the peak stays Q dB above DC; at Q = 0 the passband is unity as the spec requires. FluidSynth always runs its filter and scales the DC gain by 1/sqrt(q) (`fluid_iir_filter_impl.cpp:88-102`), which is +1.505 dB at Q = 0, 0 dB at 30 cB and −Q/20 dB per cB beyond; single notes therefore render ≈ 1.5 dB below FluidSynth `-g 1.0` at every Q by design (the +1.505 dB offset is FluidSynth's, the Q/2 slope matches) (pinned by `packages/comparison/test/renderers/effects-off-unity.test.ts`).
5. **Gain and mix.** Sample × volume envelope × ramped base gain (× per-sample tremolo when mod-LFO → volume ≠ 0), equal-power pan, accumulated into scratch L/R and into the reverb/chorus/delay send buses. A send bus is skipped while its send is 0 or (reverb, chorus) while that effect unit is disabled (`Voice.reverbBusActive/chorusBusActive`, set by the `Synthesizer` each block).

In `silentMode` (channel muted, or another one solo) the base gain ramps to 0 over one block; from then on all state advances (envelopes, LFOs, oscillator) but the filter and mix stages are skipped.

### Pitch Increment (`Oscillator`)

```
rootCents = rootKey * 100 - pitchCorrection
increment = (origSampleRate / outputSampleRate) * centsToMultiplier(pitchCents - rootCents)
```

`SynthHelper.centsToMultiplier` truncates the offset toward zero to whole cents and combines two table reads, `MathTables.centsToMultiplier[rem] × MathTables.pow2Signed[octave + 64]` (floored octave, remainder 0…1199; `Math.pow` only beyond ±64 octaves) — no `%`, no recursion.

`pitchCents` is the fully resolved pitch sum from `Voice.updateParameters` (see Modulator section below).

`rootCents` is the sample's actual recorded pitch in absolute cents. `pitchCorrection` (SF2 §7.10,
an INT8 in the shdr chunk) is the number of cents needed to shift the sample upward into its correct
pitch — i.e. the sample was recorded that many cents flat of `rootKey`. Subtracting it embeds the
recording offset into `rootCents`. It belongs **only** in `rootCents` — including it in `pitchCents`
too would cause it to apply twice, shifting every note sharp by `pitchCorrection` cents.

### DAHDSR Envelopes (`Envelope`)

Two envelopes per voice, both with `value` as a linear level in [0, 1]: **volume** (amplitude factor) and **modulation** (depth factor applied to pitch/filter generators). They are advanced per sample by `Envelope.renderBlock`.

- **Time generators**: `Voice.noteOn` clamps delay and hold to −12000…5000 tc and attack, decay and release to −12000…8000 tc (SF2 §8.1.3); −32768 skips a phase (§8.1.2 gen 35 "no hold"). The release is additionally floored at −7200 tc (~16 ms) to avoid clicks.
- **Delay / Hold**: sample counter against a precomputed frame count. A key-off during the delay ends the envelope at once (its level is zero).
- **Phase counter**: one `int32` sample counter times delay, attack, hold, decay and release. It does not run in sustain (no transition depends on it there and key-off restarts it), so it stays in range for notes of any length.
- **Attack**: volume attack is a linear ramp in amplitude (convex on a dB scale). The mod-envelope attack is shaped by the SF2 convex curve (`MathTables.convexCurve`, interpolated) as FluidSynth does (`fluid_rvoice.c:367`); release from a running attack starts at the shaped level.
- **Decay**: linear ramp at a fixed slope, so reaching sustain takes `sustain / full range` of the decay time (SF2 §8.1.2 gen 36). Volume envelope: linear in centibels at 1000 cB (100 dB) per decay time; mod envelope: linear in amplitude at 100 % per decay time.
- **Release**: linear from the current level at a fixed slope: volume envelope 960 cB (96 dB) per release time, mod envelope 100 % per release time, so releasing from a lower level takes proportionally less time.
- **Sustain**: volume envelope sustain is in centibels (0 = max volume, clamped to 1440); mod envelope sustain is in 0.1% units (0–1000).
- **End**: the volume envelope ends (`finished`, the voice is freed) as soon as its attenuation reaches 710 cB (71 dB): a release ends at 710 cB, a decay towards a sustain ≥ 710 cB ends when it passes 71 dB, and a sustain ≥ 710 cB ends at once. SF2 §9.1.7 and FluidSynth jump to zero at 96 dB; the cut 25 dB lie 71 dB or more below the voice's own level. The end is relative to the voice's own level, not an absolute output level (FluidSynth's additional noise-floor end, `fluid_rvoice.c:85-94` with `FLUID_NOISE_FLOOR` = 2·10⁻⁷, is absolute): an end at a total attenuation including velocity and static attenuation saves no more voice time at the same deviation in loud songs and deviates more in quiet ones. `check:release-end` in `packages/alphasynth-bench` renders songs against a 96 dB reference build and holds the deviation below the acceptance gate (peak ≤ −60 dBFS, error energy ≤ −80 dB, every 2048-frame window ≥ 30 dB below the signal or below −90 dBFS).
- **Key scaling**: hold and decay timecents add `(60 − key) × scale` (SF2 §8.1.2 gens 39/40: a scale of 100 makes the time track the keyboard; there is no key scaling for attack/release).
- **Minimum note length**: `Voice.noteOff` arriving less than 10 ms after the key-on is applied once 10 ms have rendered (FluidSynth default), so note-on/note-off pairs on the same tick still sound.
- **Fast release**: `Envelope.fastRelease(−2000 tc)` replaces the release time of a voice terminated by an exclusive class (0.315 s per 96 dB, `fluid_voice.c:1404`).

### LFOs (`Lfo`)

Two LFOs per voice: **vibrato** (pitch) and **modulation** (pitch + filter + volume).

- Waveform: **triangle** (not sine). Output range −1…+1.
- Delay: specified in timecents. While delay is active, output is exactly 0 (using the −32768 sentinel). The `int32` delay counter stops once the delay has elapsed.
- Rate: specified in absolute cents → Hz via `centsToFrequency`.

### Portamento (Pitch Glide)

Per-voice pitch interpolation engine triggered by CC65 (Portamento On/Off) and timed by CC5 (Portamento Time). Each voice holds five pre-allocated fields: `_portamentoActive`, `_portamentoSourceCents`, `_portamentoTargetCents`, `_portamentoProgress`, and `_portamentoRate`.

**Glide source selection** (in `noteOn`, priority order):
1. CC84 (Portamento Control) ≥ 0: one-shot source note, consumed after use.
2. CC65 ≥ 64 and channel has a previous note (`lastPlayedNote`): source = last note.
3. Otherwise: no portamento.

**Glide rate**: pre-computed at `noteOn` from CC5: `glideTimeSec = 0.001 × 2^(cc5 × 0.062)`. CC5=0 is instant (rate = 1.0). The rate is `1 / (glideTimeSec × sampleRate)` — progress per sample.

**Per-sample update** (pitch stage of `processBlock`): linear interpolation in cents between source and target, advancing `_portamentoProgress` by `_portamentoRate` each sample. When progress ≥ 1.0, glide deactivates. The portamento offset is additive to `_basePitchCents`, layered under pitch bend, LFO, and mod envelope.

**Channel state**: `lastPlayedNote` (updated on each `noteOn`) and `portamentoControlNote` (set by CC84, consumed on next `noteOn`). Both reset by CC121.

### Control-Rate Parameter Update (`Voice.updateParameters`)

Called once per 64-sample block. Computes all generator sums including modulator contributions:

**Pitch (cents):**
```
basePitch     = gen[OverridingRootKey or SampleID root] + gen[ScaleTuning] × (key - root) + gen[FineTune] + gen[CoarseTune]*100
              ← each generator is gen + modContrib, clamped to its range (GeneratorLimits); FineTune includes default
                modulator #10 (the pitch wheel)
              ← pitchCorrection is NOT included here; it lives only in rootCents (Oscillator)
portamento    = interpolated offset from source to target pitch (per-sample, see Portamento below)
envPitch      = modEnvelope.value × gen[ModEnvToPitch]
lfoPitch      = modLfo.value × gen[ModLfoToPitch]
bendPitch     = (none: the wheel arrives through modulator #10 inside basePitch)
perNote       = channel.noteBendOffset(key) / 8192 × bend range (per-note pitch bend, 0 when none; see Per-note pitch bend)
transpose     = channel.transpose * 100
tuning        = channel.tuning
totalPitch    = basePitch + portamento + envPitch + lfoPitch + perNote + transpose + tuning
```

**Volume (centibels, positive = quieter):**
```
totalVol = gen[InitialAttenuation] * 0.4
         + modContrib targeting attenuation
         + modLfo.value × gen[ModLfoToVolume] × −1   ← positive depth: a positive LFO excursion raises the volume
         + volEnvelope.valueCB
         + channelMixCB          ← CC7, CC11, mixVolume
totalVol = max(0, totalVol)      ← clamp (0 = loudest); the tremolo boost is limited to the attenuation headroom
```

**Filter:**
```
cutoffCents = gen[InitialFilterFc]
            + modContrib targeting filter cutoff
            + modEnvelope.value × gen[ModEnvToFilterFc]
            + modLfo.value × gen[ModLfoToFilterFc]
resonanceCB = gen[InitialFilterQ] + modContrib targeting filter Q
```
An AWE32 NRPN (below) replaces `gen[InitialFilterFc]` / `gen[InitialFilterQ]` in these sums while active.

**Effects sends:**
```
reverbSend  = clamp(gen[ReverbEffectsSend]  + modContrib, 0, 1000) / 1000
chorusSend  = clamp(gen[ChorusEffectsSend] + modContrib, 0, 1000) / 1000
delaySend   = cc[94] / 127

// Percussion channels: NRPN drum send overrides replace the above if set (>= 0)
if percussion && drumReverbSend >= 0: reverbSend = drumReverbSend / 127
if percussion && drumChorusSend >= 0: chorusSend = drumChorusSend / 127
```

---

## Modulator Evaluation (`ModulatorProcessor`)

### Default Modulators

The 10 default modulators (SF2 §8.4) are built once from `ModulatorProcessor.createDefaultModulators` and cloned into every region:

1. Velocity → Initial Attenuation (concave, descending, 960)
2. Velocity → Filter Cutoff (linear, descending, −2400)
3. Channel Pressure → Vibrato LFO Pitch Depth (linear, 50)
4. CC1 (Mod Wheel) → Vibrato LFO Pitch Depth (linear, 50)
5. CC7 (Volume) → Initial Attenuation (concave, descending, 960)
6. CC10 (Pan) → Pan (linear, bipolar, **500**)
7. CC11 (Expression) → Initial Attenuation (concave, descending, 960)
8. CC91 (Reverb) → Reverb Send (linear, 200)
9. CC93 (Chorus) → Chorus Send (linear, 200)
10. Pitch Wheel → Fine Tune (bipolar linear, 12700, amount source = pitch wheel sensitivity): `12700 × (2·bend/16384 − 1) × sensitivity/128` cents; 198.4 cents at full bend with 2 semitones.

**Documented divergence (#6).** SF2 2.04 §8.4.6 prints amount 1000. The pan generator's range is ±500 (0.1 % units), so 1000 would sweep the full range between CC10 = 32 and 96. FluidSynth (`fluid_synth.c:454-457`), the SoundFont-Spec-Test README (CC10 0..127 equal pan −50..+50 %) and the recorded hardware use 500, as does alphasynth.

Modulator #10 is an ordinary modulator: an instrument modulator identical to it (source 0x020E, dest 52, amount source 0x0010) with amount 0 removes pitch bend (§9.5.1); fonts can route the wheel to other generators with source 14. The per-note bend of `noteBend` (see Per-note pitch bend), transpose and channel tuning stay additive on top via `Voice.perNoteBendCents`.

### Sources and Curves (SF2 §8.2, §9.5.3 Table 2)

- A 7-bit source value `v` is normalised by **128**: unipolar `v/128`, descending `(127 − v)/128`, bipolar `2·x − 1` (so CC10 = 64 is exactly the centre; the maximum maps to 127/128, and for bipolar sources 127/128 itself, FluidSynth `fluid_mod.c:383`). The pitch wheel (source 14) is 14-bit (range 16384); its sensitivity (source 16) is the RPN 0 value in semitones (including its cents part) over 128. Sources: 0 none (constant 1), 2 velocity, 3 key, 10 poly pressure (no per-key pressure state, reads 0), 13 channel pressure, 14, 16, CC, 127 link. The key and velocity sources see the gen 46/47 overrides.
- Concave/convex curves index their 128-entry tables with the integer part of `128·x`, computed on dyadic rationals (exact), mirrored for negative values (`−curve(128·|x|)`) and capped at 127/128 (FluidSynth `fluid_mod.c:360-400`). Switch: unipolar threshold 0.5, bipolar threshold 0.
- Reserved or illegal sources make the whole modulator ignored (`ModulatorProcessor.isValidSource`, applied when regions are resolved): reserved general controllers, CC 0/6/32/38/98–101/120–127 (CC LSBs 33–63 are accepted, as FluidSynth), curve types above 3, link as an amount source, a link primary source nobody feeds. Unknown destinations are ignored.

### Merge Rules

At region-build time (`Sf2RegionResolver._buildModulators`, SF2 §7.4, §9.5.1):
- Invalid modulators are dropped first.
- Instrument-zone modulators (global then local) replace an identical modulator in the list (defaults and earlier instrument modulators); amount 0 removes it.
- Preset-zone modulators (global then local) are de-duplicated among themselves — a later identical modulator replaces an earlier one, so a local modulator supersedes a global one — and are then **added** on top of the instrument list (they never replace instrument modulators); zero amounts are dropped.
- Identity is (srcOper, destOper, amtSrcOper); the transform is not part of it (FluidSynth, REQ-A8-40).
- Linked modulators (§9.5.4): a destination with bit 15 set addresses a modulator of the same zone by index. Chains are validated (target in range and receiving the link, no cycles, receivers have a feeder), ordered feeders first and appended after the replace rules (outside de-duplication) with destinations rewritten to indices of the final list. A receiver's source value is the sum of its feeders' outputs, clamped to [0, 127] and read as a 7-bit source; the spec leaves this normalisation open, and FluidSynth/SpessaSynth do not support links.

`ModulatorProcessor.mergeModulators` is a reference implementation of the instrument-level rules for tests and `SfSpecTestRunner`; the engine does not call it.

### Destinations

`ModulatorProcessor.evaluate` writes the summed contribution of every modulator per generator into `Voice._modContrib`; source values and link inputs go through the voice's scratch array (`Voice._modScratch`, `ModulatorProcessor.scratchLength`), so evaluation allocates nothing. The result is reused until `Channel.modulationVersion` changes (CC, pitch wheel, channel pressure, controller reset) or key/velocity differ. With every evaluation `GeneratorLimits.clampAll` fills `Voice._genValues[index]` = generator + contribution, clamped to the §8.1.3 range (`GeneratorLimits`: pitch/filter depths ±12000, filter cutoff 1500–13500, sends 0–1000, …).

- Block rate (every control block): pitch (scale tuning, coarse/fine tune), attenuation, pan, effect sends, filter cutoff and Q, LFO/envelope depths to pitch, filter and volume.
- Note-on: LFO delay and frequency, volume- and modulation-envelope delay/attack/hold/decay/sustain/release, key-number scaling of hold/decay, sample start/end and loop offsets (gens 0–4, 12, 45, 50; the modulated end never exceeds the region's end). FluidSynth also re-applies these when a CC changes mid-note; alphasynth samples them once per note.

### Curve Types

| Type | Description |
|------|-------------|
| `Linear` | Direct proportion |
| `Concave` | `MathTables.concaveCurve[128·x]` — slow start, fast end |
| `Convex` | `MathTables.convexCurve[128·x]` — fast start, slow end |
| `Switch` | 0 for x < 0.5, 1 otherwise (bipolar: −1 / +1 around 0) |

Sources can be unipolar (0…1) or bipolar (−1…+1); the sign bit in the source flags controls this.

### Tremolo and fractional pitch

`modLfoToVolume` (gen 13) follows §8.1.3: a positive excursion of a positive depth *raises* the volume (`MathTables.centibelsToBoost`), a negative one attenuates; the boost is limited so the total attenuation never drops below 0 cB (`_lfoVolNeedsClamp`). `SynthHelper.centsToMultiplier` honours fractional cents (whole-cent table × a third-order series for the sub-cent part, error < 1e-14), so modulated and bent pitch is continuous; whole-cent inputs give bit-identical results to the table lookup.

---

## MIDI Channel State (`Channel`)

### GM Default CC Values

| CC | Default | Meaning |
|----|---------|---------|
| 7  | 100     | Channel volume |
| 10 | 64      | Pan (centre) |
| 11 | 127     | Expression |
| 71–78 | 64   | Sound control (filter Q, envelope times, vibrato params) — bipolar center |
| 91 | 40      | Reverb send |
| 93 | 0       | Chorus send |
| 100 | 127    | RPN LSB (null) |
| 101 | 127    | RPN MSB (null) |

### Control Change Handling

- **Bank Select (CC0 / CC32)**: both bytes are stored in `ccValues`; the preset is resolved at `noteOn` from the channel's current bytes and program (`Channel.getBank(mode)`), so a bank change applies to the next note, with or without a program change. A host setting, `BankSelectMode` (`ISynthesizer.setBankSelectMode`, `SynthPlayer.setBankSelectMode` → `alphasynth.setBankSelectMode`, `AudioExportOptions.bankSelectMode`), defines how melodic channels combine them; it survives `reset`, `resetGm` and `resetGs`:
  - `Gs` (default): bank = CC0, CC32 ignored (FluidSynth `synth.midi-bank-select = gs`).
  - `Mma`: bank = CC0 × 128 + CC32 (0–16383), FluidSynth `synth.midi-bank-select = mma` (`fluid_channel_set_bank_msb/lsb`, `fluid_chan.c`): each byte replaces only its own 7 bits, so the order of CC0 and CC32 does not matter, CC0 alone keeps the last LSB and CC32 alone the last MSB (0 after a controller reset). alphaTab writes 14-bit track banks this way (CC0 = bank >> 7, CC32 = bank & 0x7F) and sets this mode. SF2 `phdr.wBank` is a WORD (SF2 §7.2), so every 14-bit bank is representable; a bank the loaded fonts lack falls back as described under *Bank & Preset Lookup*. A melodic channel can select bank 128 (CC0 = 1, CC32 = 0), which is the percussion bank of the font.
  - Percussion channels select bank 128 in both modes, regardless of CC0/CC32. FluidSynth's MMA mode instead stores the raw 14-bit value on drum channels too (bank 0 after CC0 = CC32 = 0); alphasynth keeps the GM drum bank, as alphaTab's previous synthesizer did.
- **RPN (CC100/CC101 + CC6/CC38)**: Data Entry MSB (CC6) and LSB (CC38) are combined for 14-bit RPN values. RPN 0,0: MSB = semitones, LSB = cents (e.g. 2 semitones + 50 cents). RPN 0,1: 14-bit fine tuning centered at 8192, range ±100 cents. RPN 0,2: coarse tuning uses MSB only (LSB ignored per spec).
- **Sustain (CC64)**: values ≥ 64 = pedal down. On pedal release (< 64), all sustained voices on the channel are immediately released (unless held by sostenuto).
- **Sostenuto (CC66)**: values ≥ 64 = pedal down. Marks all currently active voices on the channel; those voices are held through `noteOff` until the pedal is released. New notes pressed after the pedal are not held.
- **Portamento (CC5/CC65/CC84)**: CC65 ≥ 64 enables portamento; new notes glide from `lastPlayedNote`. CC5 sets glide time (0 = instant, 127 = slow). CC84 sets a one-shot glide source consumed on the next `noteOn` (works even with CC65 off). See Portamento section under Synthesis Pipeline.
- **CC71–78 (Sound Control)**: bipolar offsets (centered at 64) applied to synthesis parameters. CC74 (brightness) and CC71 (resonance) modify filter cutoff/Q per block. CC73/72/75 (attack/release/decay) modify envelope times at note-on. CC76/77/78 (vibrato rate/depth/delay) modify mod LFO parameters at note-on.
- **NRPN (CC98/CC99 + CC6)**: Non-Registered Parameter Numbers. CC99 (MSB) and CC98 (LSB) select the parameter; when active, CC6/CC38 data entry and CC96/CC97 increment/decrement route to the NRPN instead of the RPN. The channel tracks `_nrpnActive` to determine routing. Selecting CC100/CC101 switches back to RPN mode. AWE32 filter NRPNs (CC99 = 127; CC98 = 21 cutoff, 22 resonance; value = CC38) are held per channel (`Channel.aweFilterFcActive/Cents`, `aweFilterQActive/Cb`; cutoff = 100 Hz × 2^(7646·v/128/1200), Q = 200·v/128 cB, FluidSynth `fluid_synth.c:7818`), read by `Voice.updateParameters` so sounding voices follow, and cleared by Reset All Controllers. GS drum NRPNs (MSB 24/26/28/29/30) store per-note pitch, level, pan, reverb send, and chorus send overrides in `DrumParameters` (see below).
- **CC120 (All Sound Off)**: kills all voices on the channel instantly.
- **CC121 (Reset All Controllers)**: resets all CCs to GM defaults (including CC71–78 to 64). Also clears portamento state (`lastPlayedNote`, `portamentoControlNote`) and drum parameter overrides.
- **CC123 (All Notes Off)**: releases all voices on the channel.

### Drum Parameter Overrides (`DrumParameters`)

Each channel owns a `DrumParameters` instance with five `Int32Array(128)` arrays: pitch, level, pan, reverbSend, and chorusSend. These store per-note overrides set via GS NRPN data entry (CC99/CC98/CC6). Sentinel value -1 means "not set — use default."

Only meaningful on percussion channels. In `Voice.updateParameters`, when the channel is percussion:
- **Pitch**: `(drumPitch - 64) × 100` cents added to `_basePitchCents`.
- **Level**: `(127 - drumLevel) × (960/127)` cB added to `_initialAttCB` (0=silent, 127=max).
- **Pan**: value 1–127 replaces the generator+modulator pan (0=random/use preset default).
- **Reverb/Chorus send**: value 0–127 replaces the SF2 generator send level (normalised to [0,1]).

All arrays are reset by `Channel.resetControllers()` (CC121 / GS Reset).

### Percussion Mode

Each channel has an `isPercussion` flag that determines bank routing. When true, `Channel.getBank` returns 128 (GM percussion bank) regardless of CC0, CC32 and the bank select mode. By default, only channel 9 (per port) and the metronome virtual channel are percussion.

GS SysEx "Use for Rhythm Part" (`F0 41 10 42 12 40 1X 15 YY`) can dynamically switch any channel between melodic and percussion mode. `resetGm()` / `resetGs()` restore default assignments.

---

## Multi-Port MIDI (`Synthesizer.portCount`)

Standard MIDI limits a single port to 16 channels (0–15). To support multi-port SMF files that embed more than 16 channels, the synthesizer exposes a `portCount` property.

### Channel Indexing

Total MIDI channels = `portCount × 16`. Channel indices are **absolute** across ports:

| Port | Channels | Percussion |
|------|----------|------------|
| 0 | 0–15 | ch 9 |
| 1 | 16–31 | ch 25 |
| 2 | 32–47 | ch 41 |
| … | … | … |

Channel 9 within each port (i.e. index `port×16 + 9`) always routes to percussion bank 128. Channels outside `[0, portCount×16)` are silently ignored (bounds guard replaces the old `& 0x0f` mask).

The metronome occupies the virtual channel at index `portCount×16` (one beyond the last MIDI channel) and is updated automatically when `portCount` changes.

### Setting `portCount`

Assigning `portCount` kills all active voices, resets the effects chain, and rebuilds the channel/program arrays. It is safe to call between `synthesize` calls; never set it during a render call.

### SMF Port Prefix Meta-Event

`MidiParser` reads the SMF **Port Prefix** meta-event (`0xFF 0x21`) to determine which port each track targets, then remaps track-local channel numbers to absolute indices before serialising events. This is how a multi-port MIDI file maps naturally onto the flat channel array.

---

## Mix Controls & Playback (`Synthesizer`, `Channel`)

### DAW-Level Channel Controls

Each channel has DAW-level controls independent of the MIDI data; controller resets and seeks leave them alone:
- `mixVolume` — linear gain applied on top of CC7/CC11 (1.0 = unity, 0.0 = silence)
- `programOverride` — MIDI program played from the next note on instead of the channel's bank and program (-1 = none): bank 0 on melodic channels, the kit of bank 128 on percussion channels. The synthesizer keeps tracking the channel's own program and bank. A change queues the decode of the SF3 samples the song's notes need with it
- `panOverride` — CC10 value replacing the channel's own (-1 = none). `ccValues[10]` holds the override, so voices read it like any CC10; the channel's own value is tracked beside it
- `muted` — when true, voices fade out over one block, then advance their DSP state without output (seamless unmute)
- `solo` — when any channel is soloed, only soloed channels are audible

Solo state is propagated via `updateSoloState()` after every `setSolo` call. The synthesizer maintains an `anySolo` flag; each channel's `isAudible` is `!muted && (!anySolo || solo)`.

### Global Tuning (GS SysEx)

The synthesizer maintains two global pitch offsets applied to all voices:
- `_masterTuningCents` — GS Master Tuning (address 40 00 00), range ±100 cents. Set via `setMasterTuning(cents)`.
- `_masterKeyShiftCents` — GS Master Key Shift (address 40 00 05), range ±24 semitones (stored as cents). Set via `setMasterKeyShift(semitones)`.

Both offsets are added to each voice's `perNoteBendCents` in the render callback, alongside channel pitch bend, so they take effect per control block. Both are reset to 0 by `resetGm()`.

**Per-note pitch bend.** The `noteBend` `MidiEvent` (`channel`, `key`, unsigned 32-bit MIDI 2.0 `value`, centre 2^31; alphaTab `PerNotePitchBend` 0x60, no SMF1 representation) is scaled by the sequencer to 14-bit wheel units and dispatched to `ISynthesizer.noteBend`. `Channel` stores a per-key offset from centre; the offset reaches every active voice of that key on the channel (releasing ones too) as `Voice.noteBendOffset`, and the render callback adds `offset / 8192 × bend range` to `perNoteBendCents` next to the channel bend, so it is applied once per control block and the block-rate pitch path stays in use. New voices pick the key's current offset at `noteOn`. The offset is cleared by `noteOff` of the key, CC120, CC123 and controller reset; voices that already carry it keep it while releasing. Seek replay skips `noteBend`.

### Seek Reset (`resetForSeek`)

Kills all voices and resets all channel CC values to GM defaults, but preserves current program numbers. Intended to be called by a sequencer when jumping to a new playback position.

Because `resetForSeek` wipes channel CCs back to GM defaults, any CC/program/pitch-bend events already dispatched earlier in the track would be lost after a seek. To restore per-channel state consistent with the new playback position, `MidiSequencer.seek(tick, synth)` accepts an optional `synth` argument and replays every non-note event in `[0, tick)` onto it. The `SynthWorkerHandler` passes the synth on its pause-resume, explicit-seek, and loop-to-start paths in this order:

1. `synth.resetForSeek()` — drain voices, reset CCs to GM defaults.
2. `sequencer.seek(tick, synth)` — re-dispatch past CCs, program changes, pitch bend, channel pressure, tempo/timeSig changes, and global SysEx.

Note events and metronome clicks are skipped during replay to avoid audible artefacts. Without this replay, pausing and resuming a MIDI file that sets CCs at tick 0 (e.g. `CC7=72` on a channel) would lose those values and play ~5.8 dB louder on resume.

### Output Level

Voices follow the SF2 levels: a voice at 0 cB total attenuation plays its sample at the sample's full scale (§8.1.3 gen 48), with the default modulators of §8.4 for velocity, CC7 and CC11 and the equal-power pan. A song sums many such voices plus the effect returns, so the interleave step scales the whole mix by `SynthConstants.OutputGain` = 0.25 (−12 dB) before the master volume. This gain is the reference level: a master volume of 1.0 (100 %) plays the mix at it, and the master volume scales it linearly. The value is chosen for the loudness a player is expected to have without a limiter: a typical multi-track song plays at about −23 LUFS (EBU R128), and the densest songs measured stay 2.5 dB below full scale. Measured with sonivox.sf2 at master volume 1.0 (integrated loudness, sample peak): canon.gp5 (9 tracks) −22.6 LUFS / 0.48, nightwish.gp5 −22.4 LUFS / 0.41, fade-to-black.gp4 (10 tracks) −19.5 LUFS / 0.75, full-song.gpx −29.3 LUFS / 0.22, serenade.gp −28.9 LUFS / 0.16; without the output gain these songs reach peaks of 1.93 and 2.99 on canon and fade-to-black. The per-voice path matches FluidSynth at `synth.gain` 1.0 within about 2 dB (measured per track on the same songs, 1.2–2.6 dB below it, of which 1.5 dB is FluidSynth's filter gain, see BiQuad filter), so the output is about as loud as FluidSynth at its default `synth.gain` 0.2. Thresholds on the output (the −80 dBFS tail end of one-shots, the absolute release-end gates of the bench) are output levels and apply after this gain.

### Master Volume

`Synthesizer.setMasterVolume(volume)` takes the same SysEx Universal Real-Time Master Volume 14-bit value MIDI files send (F0 7F 7F 04 01 LL MM F7). The resulting gain is clamped to `[0, 3.0]` rather than the spec's `[0, 1]` — values above 16383 act as a boost (32766 ≈ 2.0×, 49149 ≈ 3.0×), matching alphaTab's `masterVolume` range. Values above 49149 saturate at 3.0×; negative inputs saturate to silence. The clamp lives in one place (`Synthesizer.setMasterVolume`); the ramp-aware interleave step multiplies the clamped factor in unchanged.

### Reset Semantics (`SynthWorkerHandler` parity with alphaTab)

The timeline decides and reports a stop, the natural end, a song load and a seek: the player gets a seek-flagged `positionUpdate` at the target (the range start for stop, end and load, with the new `endTick` after a load) and, except for a seek, `stateChanged(stopped=true)`, after `finished` at the natural end. The renderer carries them out with the reset paths below and reports only its own `stateChanged`, which the host consumes.

| Path | Trigger | Kills voices | Flushes ring | Reloads MIDI | Leaves phase |
|------|---------|:---:|:---:|:---:|:---:|
| `_handleTransport(Stop)` | the timeline's stop command (explicit `stop()`, the natural end, a song load while playing) | ✅ | ✅ | ✅ (restore saved song) | `Idle` |
| natural end after the drain | the renderer's own end, reported as `PlayedPart.End` | ✅ | ✅ | ❌ | `Idle` |
| `_loadMidi` | `loadMidi()`, after the timeline's stop | ✅ | ✅ | new MIDI | `Idle` |
| `_handleSeek` | the timeline's seek command | ✅ | ✅ | restarts the count-in towards `tick` if in count-in | preserved (ramps → `Playing`, `PauseFade` → `Idle`) |
| `resetChannelStates` | explicit `SynthPlayer.resetChannelStates()` | ❌ | ❌ | ❌ | preserved (clears program/pan overrides, mute, solo, transposition only) |

`_resetToStopped(tick)` is the common primitive of stop, natural end and `_loadMidi`: kill voices, seek to the tick with CC replay, flush, `stateChanged(stopped=true)`. It does NOT itself reload a MIDI; the caller loads the correct MIDI first (saved song for `stop`, new events for `loadMidi`).

**Design decisions vs alphaTab:**

- **`loadBank` during playback stays seamless.** alphaTab pauses before swapping the preset; alphasynth2 does NOT — the `SoundBankManager` supports multi-bank stacks so new voices resolve against the updated bank chain while sounding voices continue from their cached sample data. alphaTab's pause was a TinySoundFont limitation (single active bank, no hot-swap), not a design choice. Appending additional banks mid-play is supported.
- **`removeSoundBank` during playback stays seamless.** Same philosophy: active voices continue using the cached sample references they captured at `noteOn` time, subsequent note-ons resolve against the remaining banks (or are silent if nothing matches). No `bankCount` getter is exposed — the caller tracks its own bank-id inventory.
- **Seek replays past events for both directions.** alphaTab optimises forward seeks by not soft-resetting; alphasynth2's uniform "`resetForSeek` + replay" pass is a hair more expensive for long forward jumps but correctness-robust (a forward seek past a CC/program change still needs that CC/program applied). Seek during count-in brings the channels to the target tick in the real MIDI, then restarts the count-in towards it.
- **Pause → resume uses a fade-out + flush + seek-with-replay on resume.** This matches alphaTab and keeps CCs set before the pause point, such as a tick-0 CC7 (see `resetForSeek` note above).
- **`resetChannelStates` is a mixer reset** (alphaTab `TinySoundFont.resetChannelStates`): program and pan overrides, mute, solo and transposition of every channel are cleared; no voice kill, no controller reset, no ring flush, no position update.

---

## Metronome (`MetronomeGenerator`, `CountInController`)

The metronome runs on a virtual channel at index `portCount×16` (always one beyond the last MIDI channel), mapped to percussion bank 128, program 0. With the default single-port config this is channel 16; it moves automatically when `portCount` is changed.

### Percussion Key and Accentuation

All metronome beats use a single MIDI percussion key (GM key 33 = Metronome Click) with velocity-based accentuation. This ensures compatibility across soundfonts — key 33 is present in most GM percussion banks — and produces a consistent timbre where accent is conveyed through dynamics.

| Accent level | Velocity | Usage |
|--------------|----------|-------|
| Strong | 120 | Down-beat (beat 1) |
| Medium | 90 | Off-beats in compound meters |
| Weak | 70 | Regular beats |

SF3 soundfonts require sample decoding before playback. The worker handler automatically decodes bank 128 / program 0 / key 33 when `decodeSamples` is called, since metronome events are generated internally and not present in the MIDI file.

### Event-Driven Beats (Playback)

During normal playback, metronome beats are generated internally by `MidiSequencer.load()`. It walks the tempo map and time-signature map to create `MidiMetronomeClickEvent` objects at every beat position — unless the loaded events contain clicks of their own, which then replace the grid (see *MIDI Event Subscription*). These are merged with the MIDI events and converted to `SynthEvent` objects with sample positions. During playback they are dispatched via `Synthesizer.triggerMetronomeBeat(key, velocity)`, which allocates a percussion voice on the virtual channel. Because beats live in the sequencer's event stream, the metronome automatically follows play/pause/stop/seek — no separate state management.

### No Autonomous Beat Clock

The synthesizer has no beat clock of its own for count-in: count-in is handled exclusively by `SynthWorkerHandler` via the playlist-style approach described below. `CountInController` and the `_countInGenerator` field exist but are inert.

### MIDI-Driven Tempo and Time Signature

Tempo and time signature values come directly from MIDI meta events (FF 51 and FF 58) — no BPM conversion. `MidiSequencer.load()` creates synthetic `MidiTempoChangeEvent` and `MidiTimeSignatureChangeEvent` objects from the tempo/time-signature maps and merges them into the event stream. These are dispatched to the synth during playback at their correct sample positions.

The initial values at tick 0 are extracted from `tempoMap[0]` / `timeSigMap[0]` and applied at load time via `Synthesizer.setTempo` / `Synthesizer.setTimeSignature`.

Tempo and time-signature changes are forwarded to both `_metronomeGenerator` and `_countInGenerator`. `MetronomeGenerator.setTempo(µs, sampleRate)` recomputes `_samplesPerBeat` **without** resetting `_sampleCounter`, keeping the beat clock phase-continuous across mid-song tempo changes. This is relevant only for the count-in path; during playback the pre-computed event positions already reflect tempo changes.

### Volume

The synthesizer tracks `_metronomeVolume` (regular metronome) and `_countInVolume` (stored for the worker handler's use). `setMetronomeVolume` stores `_metronomeVolume`, updates the regular generator's volume gate, and sets the metronome channel's `mixVolume`. The worker handler manages volume switching between count-in and regular metronome via `setMetronomeVolume()`. `triggerMetronomeBeat` returns early when `mixVolume <= 0` to avoid wasting voice pool slots on silent clicks.

### Count-In

The timeline decides: a play with a count-in volume above 0 starts with a count-in (while the played frames or the platform clock drive the time; a media driving it has none), and the transport command says so. `CountInPlanner` plans it for the song and the start tick, and both the renderer and the timeline call it, so their count-ins are identical: the renderer renders the clicks, the timeline reports them in `midiEventsPlayed` from its own copy while the reports name the count-in part, reports no song position meanwhile, and reports `countInFinished` when the renderer reports the count-in as rendered (`countInRendered`).

`SynthWorkerHandler` transitions to `GenerationPhase.CountIn` and plays a MIDI with only metronome clicks through the normal sequencer pipeline, leading into the current song tick (`_countInResumeTick`). Like alphaTab's `generateCountInMidi` it counts one full bar and continues to the beat the playback starts on, at the tempo and time signature of that tick: when the next click of the song's metronome (`MidiSequencer.findMetronomeClick`: the loaded clicks, else the grid) is less than one beat away, the count-in has `numerator + beatInBar` clicks and is shortened by the distance to that click, so the song continues on the same grid (4/4 starting on beat 3: 6 clicks). Before it starts, the channels are brought to the resume tick (reset + seek with replay). When it finishes, the handler transitions to `GenerationPhase.Playing` and seamlessly loads the real MIDI at the resume tick — no flush, so the last click's audio stays buffered. A song-start position segment and the `_countInDraining` flag keep the reports in the count-in part until the count-in audio has played. The metronome channel volume is set to `_countInVolume` during count-in via `setMetronomeVolume()` and restored to `_metronomeVolume` after.

---

## Effects Chain (`EffectsChain`, `ReverbEffect`, `ChorusEffect`, `DelayEffect`)

### Architecture

Each voice writes to separate scratch send buffers (reverb L/R, chorus L/R, delay L/R) scaled by its `reverbSend` / `chorusSend` / `delaySend` values. After all voices in a block are processed, `EffectsChain.processBlock` runs reverb, chorus, and delay on these accumulated send buffers and mixes the wet output back into the main L/R scratch buffers.

### Reverb (`ReverbEffect`)

Freeverb topology: 8 parallel comb filters + 4 series allpass filters per channel. Three tunable parameters: room size (comb feedback), damping (high-frequency IIR), and stereo width (L/R cross-mix). `setParameters(roomSize, damping, width)` reconfigures the effect without reallocating delay lines. The tail continues to decay naturally after all voices stop.

### Chorus (`ChorusEffect`)

3 delay lines per channel, each modulated by a sine LFO (`MathTables.sinTable`) at slightly different rates (spread around a base rate). Three tunable parameters: LFO rate (Hz), modulation depth, and feedback (output mixed back into the delay write). `setParameters(rate, depth, feedback)` reconfigures the effect without reallocating buffers. Creates a widening/thickening effect; with high feedback, produces flanging.

### Delay (`DelayEffect`)

Stereo ping-pong delay with cross-feedback and one-pole lowpass damping on the feedback path. Two circular delay lines (left/right); input enters the left line and each delayed tap crosses to the opposite channel before being fed back. Default parameters: ~340 ms delay, 0.35 feedback, 0.3 damping. Send level controlled by CC94 (normalised 0–127 → 0–1).

### GS Type Selection (`EffectsChain`)

GS SysEx messages at addresses `40 01 30` (reverb type) and `40 01 38` (chorus type) select from 8 preset parameter sets each. `EffectsChain.setReverbType(type)` and `setChorusType(type)` map the GS type number (0–7) to a parameter set and call the corresponding effect's `setParameters()`. Reverb types 6–7 (delay-based) fall back to Hall 1 parameters; chorus types 6–7 (short delay) set depth=0 to bypass modulation. The event path is: `MidiParser._parseSysEx()` → `MidiReverbTypeEvent`/`MidiChorusTypeEvent` → `MidiSequencer` → `ISynthesizer.applyReverbTypeSysEx()`/`applyChorusTypeSysEx()` → `EffectsChain`.

**Host bypass.** `ISynthesizer.setReverbType(-1)` / `setChorusType(-1)` is a host-level switch that survives GM/GS resets and ignores SysEx types from MIDI content (FluidSynth `synth.reverb.active`); a host `setReverbType(0–7)` re-enables it. While both are off the delay send bus is bypassed too.

---

## Voice Pool (`VoicePool`)

Pre-allocated pool of `Voice` objects managed via a free-stack for O(1) alloc/free.

- Starts at `DefaultVoicePoolSize` (128), grows in `VoicePoolGrowthBatch` (32) steps up to `VoicePoolHardMax` (512).
- When the pool is exhausted, **voice stealing** kills the lowest-priority active voice:
  1. Prefer voices in Release phase over Sustain/playing.
  2. Among candidates in the same phase, steal the quietest (highest attenuation centibels).
- Exclusive class (SF2 §8.1.3 gen 57): on `noteOn`, before any voice of the new note starts, every active voice with the same non-zero exclusive class on the same channel gets `Voice.fastRelease()` (volume release −2000 tc, immediate regardless of minimum note length). Zones of the same key-on never terminate each other; the terminated voices free their slots when the fast release ends.

### Repeated Keys

A note-on for a key that is still held on the same channel releases the earlier voices of that key before the new ones start (`Synthesizer._releaseKey`, the same release as a note-off: the minimum note length applies, and a held sustain or sostenuto pedal keeps them sounding until it is lifted). SF2 does not define this case and MIDI 1.0 leaves it to the receiver. GS does (Roland SC-8850 Owner's Manual, part parameter `40 1x 14` ASSIGN MODE, p. 238): SINGLE silences the earlier note, LIMITED-MULTI continues it "to a certain extent", FULL-MULTI lets it sound for its natural length; the defaults are LIMITED-MULTI for normal parts and SINGLE for the drum part. alphaSynth implements LIMITED-MULTI with the voice's own release as the extent, as FluidSynth does with its default `synth.note-cut` 0 (`fluid_synth_release_voice_on_same_note_LOCAL`), and applies it to drum parts too instead of SINGLE, as FluidSynth does: a repeated cymbal or snare fades out instead of being cut. The ASSIGN MODE SysEx is not parsed.

Without this, notes of the same pitch at the same time on one channel stacked: identical voices started on the same sample add up in phase, so five unison notes (the "Intro" track of `fade-to-black.gp4` writes B3 on five tab strings) played about 14 dB louder than one; FluidSynth plays that track 11.6 dB quieter than the stacked voices did. A note-off still releases every voice of its key, so notes of the same key with different lengths end at the first note-off.
