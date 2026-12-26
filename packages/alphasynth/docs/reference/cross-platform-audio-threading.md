# Cross-Platform Audio Threading Reference

This document describes how each target platform hosts the synthesis engine
on its own thread and delivers the rendered audio to the audio callback. The
engine (`src/core`, `src/player`) is transpiled and platform-agnostic:

```
synth.synthesize(output)   // fills Float32Array with interleaved stereo PCM
sequencer.advance(synth, blockSize)  // fires MIDI events, returns true at end
```

`SynthWorkerHandler` runs the render loop and writes into an `ISynthAudioSink`
(`src/player/ISynthAudioSink.ts`), the only seam between the transpiled code
and the platform audio path:

```ts
interface ISynthAudioSink {
    readonly writableFrames: number;               // frames acceptable without exceeding the target fill
    write(samples: Float32Array, frames: number): void;
    commit(): void;                                // hand over a partial chunk (end of burst, finish drain)
    flush(fadeFrames: number): number;             // drop queued audio after a consumer-side fade; new epoch
}
```

The host calls `handler.requestRender()` when the consumer frees space and
`handler.onSamplesPlayed(epoch, framesPlayed)` with the consumer's position
reports. Each platform implements the sink differently:

- **Web**: `PortAudioSink` — pooled transferable chunks over a worker ↔ AudioWorklet `MessagePort`; no `SharedArrayBuffer`.
- **C# / Kotlin**: `SynthAudioSink`, an SPSC ring read by the audio callback (see *Native Ring Sink*).

## Architecture (All Platforms)

```
UI Thread              Synthesis Thread          Audio Thread
---------              ----------------          ------------
control msgs -------->  SynthWorkerHandler        callback():
(play, load, etc.)      Synthesizer                 take frames from sink
                        MidiSequencer               copy to output (fade on flush)
                        |                           |
                        render loop:                report (epoch, frames played)
                          synthesize(scratch)        signal space freed
                          sink.write(...)
                        |
UI <-- events --------  position reporting
```

**Three components per platform:**
1. **Synthesis thread** — owns the engine, renders audio into the sink
2. **Audio output** — platform audio callback, plays what the sink delivered and reports frames played
3. **Sink transport** — web: transferred chunks; native: SPSC ring with atomic indices

Position is output-driven on every platform: only frames the audio callback has
played count, and every report carries the flush epoch so reports from before a
seek/stop/pause are ignored.

---

## Native Ring Sink (C#, Kotlin)

`SynthAudioSink` (`packages/csharp/src/AlphaTab/Synth/`,
`packages/kotlin/src/core/src/main/java/alphaTab/synth/`) is the native
`ISynthAudioSink` (in Kotlin through a forwarding adapter, which keeps the
producer side out of the public API): a single-producer single-consumer ring. Only the synthesis
thread writes; only the audio callback reads. No locks: volatile loads/stores of
absolute frame counters, plus two lock-free queues.

### State

```
written:  long, volatile   (frames written, absolute; producer)
read:     long, volatile   (frames consumed or dropped, absolute; consumer)
ring:     float[2 * capacity]   interleaved stereo; frame n lives at n % capacity
flushes:  linked list of immutable FlushRequest(epoch, marker = written at flush, fadeFrames)
reports:  ring of 256 (epoch, played) slots, consumer -> producer
```

Capacity = `bufferTimeMs * sampleRate / 1000` rounded up to whole 128-frame
blocks; it is the target fill.

### Producer (synthesis thread)

- `writableFrames = capacity - (written - read)`.
- `write`: copy in up to two segments, then publish `written`. `commit` is a
  no-op (each write is visible at once).
- `flush(fade)`: `epoch++`, append `FlushRequest(epoch, written, fade)` with a
  volatile store of the previous node's `next`; return the epoch. The worker
  allocates one small node per flush (control plane only).
- `tryTakeReport`: drained by the worker after every audio wake-up and forwarded
  to `SynthWorkerHandler.onSamplesPlayed(epoch, played)`.

### Consumer (audio callback, `read(buffer, offset, frames)`)

1. Load `written` first, then walk new flush nodes: frames beyond a marker are
   published after its node, so a node not seen yet also hides its data.
2. Per flush, exactly like `PortAudioConsumer`: when not fading, copy
   `min(marker - read, fade)` frames from the read position into a fade buffer
   and start a linear fade (`gain = remaining / total`); during a fade, a shorter
   fade continues from the current gain. Then `read = marker` (the dropped part of
   the old epoch frees immediately), `played = 0`. When no fade is needed, or when
   it ends, push the final `(oldEpoch, played)` and then `(newEpoch, 0)`.
3. Copy queued frames; on underrun write silence (counted only once the epoch
   has started); publish `read`; push `(epoch, played)` if it changed; invoke
   `dataConsumed` (wakes the worker).

The callback never blocks and never allocates. A full report ring drops the
report (counter `droppedReports`; 256 slots ≈ 2.5 s of 10 ms callbacks).

---

## JavaScript (Web)

### Threading Model
| Role | Implementation |
|------|---------------|
| Synthesis thread | `Worker` running `SynthWorkerHost.install(self)` |
| Audio callback | `AudioWorkletProcessor.process()` (128 frames/call) via `SynthProcessor.register(name)`; fallback `ScriptProcessorNode` (4096 frames) on the main thread |
| Sink | `PortAudioSink`: pool of `ceil(bufferTimeMs / 2 / 1024)` chunks of 1024 interleaved stereo frames (≈ 250 ms at the default 500 ms) |
| Consumer | `PortAudioConsumer` (shared by worklet and ScriptProcessor): chunk queue, flush fade, epochs, underrun counters |
| Synth→audio data | `postMessage({t:'chunk', epoch, frames, buffer}, [buffer])` — transferred, never copied |
| Audio→synth credit + report | `postMessage({t:'return', buffer, epoch, played}, [buffer])` per played chunk; `{t:'flushed', prevEpoch, prevPlayed, epoch, played}` when a flush fade ends |
| Control messages | `Worker.postMessage()` from main thread (`AlphaSynthWorkerMessage`) |

### Platform-Specific Notes
- **No cross-origin isolation required**: nothing uses `SharedArrayBuffer` or `Atomics`, so the page needs no COOP/COEP headers.
- One `MessageChannel` is created on the main thread; `port1` goes to the worker (`alphasynth.transport.initialize`), `port2` to the consumer (`alphasynth.transport.connect`). Audio traffic bypasses the main thread, so main-thread jank cannot starve an AudioWorklet consumer; the ScriptProcessor fallback runs on the main thread and underruns under main-thread jank by construction.
- The pool bounds the buffered audio: a chunk belongs to the consumer until returned, so credits cannot drift; stale chunks (older epoch) are returned unplayed.
- Worker render bursts are ≤ 16 blocks, and SF3 decode slices are bounded by a packet budget; between them the worker yields through a worker-local `MessageChannel` message (not `setTimeout(0)`, whose chained calls are clamped to 4 ms) to stay responsive to messages.
- The engine renders at the `AudioContext` rate (device rate unless the host injects a context).

---

## C# (.NET)

Code: `packages/csharp/src/AlphaTab/AlphaSynth/Platform/` (namespace
`AlphaTab.AlphaSynth.Platform`, compiled into the `AlphaTab` assembly with the
transpiled sources), `packages/csharp/src/AlphaTab.Windows/AlphaSynth/Platform/`
(`AlphaTab.AlphaSynth.Platform.Windows`, needs NAudio.Core),
`packages/csharp/src/AlphaTab.Test/AlphaSynth/Platform/` (MSTest).

### Threading Model
| Role | Implementation |
|------|---------------|
| Main thread | `SynthPlayer` + `ManagedThreadSynthOutput(sampleRate, bufferTimeMs, postToMain)`; replies via `postToMain` (e.g. `Dispatcher.BeginInvoke`) |
| Synthesis thread | `ManagedThreadSynthWorker`: background `Thread` (AboveNormal) running the handler's event loop |
| Control messages | `ConcurrentQueue<AlphaSynthWorkerMessage>` + `ManualResetEventSlim.Set()` |
| Microtasks / timeouts | worker-local `Queue<Action>`s (`scheduleMicrotask` after each task, `scheduleTimeout` after pending messages) |
| Audio callback | NAudio pull callback: `NAudioSynthAudioProvider : ISampleProvider` → `SynthAudioSink.Read` (use with `WasapiOut`, `DirectSoundOut`, `WaveOutEvent`) |
| Headless | `HeadlessAudioOutput(sink, sampleRate, quantumFrames)`: real-time paced pull thread (`Stopwatch`) |
| Atomic ops | `Volatile.Read/Write` on `long`/`int` fields and the flush node `Next`; `Interlocked` for counters |
| Audio → synth signal | `Interlocked.Exchange(ref signal, 1)` + `ManualResetEventSlim.Set()` |

Handler exceptions are caught per task and raised through
`ManagedThreadSynthWorker.Error`; `MessagesPosted`/`MessagesHandled` count control
traffic.

---

## Kotlin (JVM / Android)

Code: `packages/kotlin/src/core/src/main/java/alphaTab/alphaSynth/platform/`
(package `alphaTab.alphaSynth.platform`, plain JVM, in `alphaTab-core`) and
`packages/kotlin/src/android/src/main/java/alphaTab/alphaSynth/platform/android/`
(`alphaTab.alphaSynth.platform.android`, needs the Android SDK);
`packages/kotlin/src/core/src/test/java/alphaTab/alphaSynth/platform/`
(JUnit 4, run by the core's `check`).

### Threading Model
| Role | Implementation |
|------|---------------|
| Main thread | `SynthPlayer` + `JavaThreadSynthOutput(sampleRate, bufferTimeMs, postToMain)`; replies via `postToMain` (e.g. `Handler(Looper.getMainLooper())::post`) |
| Synthesis thread | `JavaThreadSynthWorker`: daemon `Thread` (priority MAX−1) running the handler's event loop |
| Control messages | `ConcurrentLinkedQueue<AlphaSynthWorkerMessage>` + `LockSupport.unpark` |
| Microtasks / timeouts | worker-local `ArrayDeque`s, same order as C# |
| Audio callback | Android: `AudioTrackSynthOutput(sink, sampleRate, quantumFrames = 512)` — float stereo `AudioTrack` (`MODE_STREAM`), write loop at `THREAD_PRIORITY_AUDIO` with `WRITE_BLOCKING` pacing |
| Headless | `HeadlessAudioOutput(sink, sampleRate, quantumFrames)`: `System.nanoTime` + `LockSupport.parkNanos` |
| Atomic ops | `@Volatile` `Long`/`Int` fields and flush node `next`; `AtomicLong` counters |
| Audio → synth signal | `AtomicBoolean.set(true)` + `LockSupport.unpark(workerThread)`; the worker `park()`s when idle |

Oboe/AAudio callbacks can drive the same `SynthAudioSink.read` from JNI if lower
latency than `AudioTrack` is needed.

### Device notes (both platforms)

The device adapters keep the device running for the player's lifetime: pause,
stop and seek are sink flushes with consumer-side fades, and position reports
advance only while the device pulls. The device's own buffer plays after the
frames are pulled, so the adapters set it as `SynthAudioSink.OutputLatencyFrames`:
`NAudioSynthAudioProvider(sink, sampleRate, outputLatencyMilliseconds)` takes the
configured device latency (e.g. `DirectSoundOut` desired latency),
`AudioTrackSynthOutput` measures the pulled frames not yet presented
(`AudioTrack.getTimestamp`, before the first timestamp the track buffer plus one
quantum). The sink holds each report of the playing epoch back until the device
has pulled that many further frames (silence included), so positions follow the
audible audio, start at 0 after a flush and never decrease within an epoch; the
reports of a flush and its fade are immediate, so pause and seek resume after
every frame the device was handed.

---

## Summary: Platform Primitive Mapping

| Concept | JavaScript | C# | Kotlin/JVM |
|---------|-----------|-----|-----------|
| **Synth→audio transport** | Transferred chunk pool (`PortAudioSink`) | `float[]` SPSC ring (`SynthAudioSink`) | `FloatArray` SPSC ring (`SynthAudioSink`) |
| **Synth thread** | `Worker` (`SynthWorkerHost`) | `Thread` (`ManagedThreadSynthWorker`) | `Thread` (`JavaThreadSynthWorker`) |
| **Main-side output** | `WebAudioOutput` | `ManagedThreadSynthOutput` | `JavaThreadSynthOutput` |
| **Audio callback** | `AudioWorkletProcessor.process()` / ScriptProcessor | NAudio `ISampleProvider.Read` (`NAudioSynthAudioProvider`) | `AudioTrack.write` loop (`AudioTrackSynthOutput`) |
| **Flush** | `flush` message, consumer fade | flush node list, consumer fade | flush node list, consumer fade |
| **Counter load/store** | n/a (message passing) | `Volatile.Read/Write` | `@Volatile` fields |
| **Audio→synth signal** | Returned chunk (`MessagePort.postMessage`) | `ManualResetEventSlim.Set()` | `LockSupport.unpark()` |
| **Synth thread sleep** | Event loop idle (no `Atomics.wait`) | `ManualResetEventSlim.Wait()` | `LockSupport.park()` |
| **Control messages** | `Worker.postMessage` | `ConcurrentQueue<T>` | `ConcurrentLinkedQueue<T>` |
| **Headless output** | n/a | `HeadlessAudioOutput` | `HeadlessAudioOutput` |

### Key Difference: JavaScript vs Native

Web Workers and AudioWorklets have isolated heaps; sharing memory would need
`SharedArrayBuffer` and therefore cross-origin isolation, which embedding pages
often cannot provide. The web sink therefore moves ownership of pooled buffers
by transfer instead of sharing them. On .NET and JVM, threads share memory by
default, so the native sink is a regular array with volatile/atomic indices.

The synthesis thread on native platforms can also use blocking waits
(`ManualResetEventSlim.Wait()`, `LockSupport.park()`) which are more efficient
than JavaScript's event-loop-driven approach. The audio callback thread must
still never block (same constraint as `AudioWorkletProcessor`).
