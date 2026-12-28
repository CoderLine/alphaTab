using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Core.EcmaScript;
using AlphaTab.Importer;
using AlphaTab.Midi;
using AlphaTab.Synth;
using AlphaTab.Synth.Player;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using MidiFile = AlphaTab.Midi.MidiFile;
using AudioExportOptions = AlphaTab.Synth.AudioExportOptions;
using Math = System.Math;
using TestClass = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethod = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// The UI thread of the tests: actions posted by the synthesis threads run on the test thread while
/// it pumps.
/// </summary>
internal sealed class NativeSynthTestLoop
{
    private readonly BlockingCollection<Action> _queue = new();

    public void Post(Action action)
    {
        _queue.Add(action);
    }

    public bool RunUntil(Func<bool> condition, int timeoutMs = 10000)
    {
        var clock = Stopwatch.StartNew();
        while (!condition())
        {
            var left = timeoutMs - (int)clock.ElapsedMilliseconds;
            if (left <= 0)
            {
                return false;
            }

            if (_queue.TryTake(out var action, Math.Min(left, 20)))
            {
                action();
            }
        }

        return true;
    }

    public void RunFor(int ms)
    {
        RunUntil(() => false, ms);
    }

    public T Await<T>(Task<T> task)
    {
        Assert.IsTrue(RunUntil(() => task.IsCompleted), "task did not complete");
        return task.Result;
    }

    public void Await(Task task)
    {
        Assert.IsTrue(RunUntil(() => task.IsCompleted), "task did not complete");
        task.Wait();
    }
}

/// <summary>The synchronization context of the test loop, as a UI thread has one.</summary>
internal sealed class NativeSynthTestContext : SynchronizationContext
{
    private readonly NativeSynthTestLoop _loop;

    public NativeSynthTestContext(NativeSynthTestLoop loop)
    {
        _loop = loop;
    }

    public override void Post(SendOrPostCallback d, object? state)
    {
        _loop.Post(() => d(state));
    }
}

/// <summary>An output device of <see cref="NativeSynthHeadlessDevice"/>.</summary>
internal sealed class NativeSynthTestOutputDevice : ISynthOutputDevice
{
    public NativeSynthTestOutputDevice(string deviceId, string label, bool isDefault)
    {
        DeviceId = deviceId;
        Label = label;
        IsDefault = isDefault;
    }

    public string DeviceId { get; }
    public string Label { get; }
    public bool IsDefault { get; }
}

/// <summary>An audio device pulling the ring in real time without playing it.</summary>
internal sealed class NativeSynthHeadlessDevice : ISynthAudioDevice
{
    private readonly HeadlessAudioOutput _output;
    private float _peak;

    public NativeSynthHeadlessDevice(SynthAudioSink sink, int sampleRate)
    {
        _output = new HeadlessAudioOutput(sink, sampleRate, 512);
        _output.QuantumRendered = (buffer, frames) =>
        {
            for (var i = 0; i < frames * 2; i++)
            {
                var a = Math.Abs(buffer[i]);
                if (a > _peak)
                {
                    _peak = a;
                }
            }
        };
        _output.Start();
    }

    public float Peak => _peak;

    public bool Disposed { get; private set; }

    public ISynthOutputDevice? Selected { get; private set; }

    public Task<IList<ISynthOutputDevice>> EnumerateOutputDevices()
    {
        IList<ISynthOutputDevice> devices = new List<ISynthOutputDevice>
        {
            new NativeSynthTestOutputDevice("headless", "Headless", true),
            new NativeSynthTestOutputDevice("second", "Second", false)
        };
        return Task.FromResult(devices);
    }

    public Task SetOutputDevice(ISynthOutputDevice? device)
    {
        Selected = device;
        return Task.CompletedTask;
    }

    public Task<ISynthOutputDevice?> GetOutputDevice()
    {
        return Task.FromResult(Selected);
    }

    public void Dispose()
    {
        Disposed = true;
        _output.Dispose();
    }
}

/// <summary>
/// A synthesizer player built like <see cref="ManagedPlatformFacade{TSettings}"/> builds it, on headless
/// devices, with the events it raised.
/// </summary>
internal sealed class NativeSynthTestRig : IDisposable
{
    public readonly NativeSynthTestLoop Loop = new();
    public readonly ManagedSynthPlayerOutputFactory Outputs;
    public readonly Settings Settings = new();
    public readonly IAlphaSynth Player;
    public readonly List<PlayerStateChangedEventArgs> States = new();
    public readonly List<PositionChangedEventArgs> Positions = new();
    public NativeSynthHeadlessDevice? Device;
    public int Finished;
    public int SoundFontsLoaded;
    public int ReadyForPlayback;

    /// <param name="outputLatencyFrames">The latency the headless device reports to the ring.</param>
    public NativeSynthTestRig(int outputLatencyFrames = 0)
    {
        Outputs = new ManagedSynthPlayerOutputFactory(Loop.Post, (sink, sampleRate) =>
        {
            sink.OutputLatencyFrames = outputLatencyFrames;
            Device = new NativeSynthHeadlessDevice(sink, sampleRate);
            return Device;
        });
        Player = SynthPlayerFactory.CreatePlayer(Outputs, Settings);
        Player.StateChanged.On(e => States.Add(e));
        Player.PositionChanged.On(e => Positions.Add(e));
        Player.Finished.On(() => Finished++);
        Player.SoundFontLoaded.On(() => SoundFontsLoaded++);
        Player.ReadyForPlayback.On(() => ReadyForPlayback++);
    }

    public static Uint8Array SoundFont(string file = "default.sf2")
    {
        return new Uint8Array(File.ReadAllBytes(
            Path.Combine(TestPlatform.AlphaTabProjectRoot.Value, "test-data", "audio", file)));
    }

    public static MidiFile Midi(string tex)
    {
        var score = ScoreLoader.LoadAlphaTex(tex);
        var midi = new MidiFile();
        new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi)).Generate();
        return midi;
    }

    public void Load(string tex, string soundFont = "default.sf2")
    {
        Assert.IsTrue(Loop.RunUntil(() => Player.IsReady), "player not ready");
        Player.LoadSoundFont(SoundFont(soundFont), false);
        Player.LoadMidiFile(Midi(tex));
        Assert.IsTrue(Loop.RunUntil(() => Player.IsReadyForPlayback), "not ready for playback");
    }

    public void Dispose()
    {
        Player.Destroy();
        Loop.RunFor(50);
    }
}

/// <summary>
/// A backing-track output whose media time the test sets, recording the calls of the player.
/// </summary>
internal sealed class NativeSynthTestBackingTrackOutput : IBackingTrackSynthOutput
{
    public readonly List<double> SeekTimes = new();
    public int PlayCalls;
    public int PauseCalls;
    public double OpenedWithBufferTime = -1;
    public readonly EventEmitter MediaEnded = new();

    public double SampleRate => 44100;
    public double BackingTrackDuration { get; set; }
    public double PlaybackRate { get; set; } = 1;
    public double MasterVolume { get; set; } = 1;
    public IEventEmitterOfT<double> TimeUpdate { get; } = new EventEmitterOfT<double>();
    public IEventEmitter Ready { get; } = new EventEmitter();
    public IEventEmitterOfT<double> SamplesPlayed { get; } = new EventEmitterOfT<double>();
    public IEventEmitter SampleRequest { get; } = new EventEmitter();

    public void SimulateTime(double timeMs)
    {
        ((EventEmitterOfT<double>)TimeUpdate).Trigger(timeMs);
    }

    public void SeekTo(double time)
    {
        SeekTimes.Add(time);
    }

    public void LoadBackingTrack(AlphaTab.Model.BackingTrack backingTrack)
    {
    }

    public void Open(double bufferTimeInMilliseconds)
    {
        OpenedWithBufferTime = bufferTimeInMilliseconds;
        ((EventEmitter)Ready).Trigger();
    }

    public void Play()
    {
        PlayCalls++;
    }

    public void Pause()
    {
        PauseCalls++;
    }

    public void Destroy()
    {
    }

    public void AddSamples(Float32Array samples)
    {
    }

    public void ResetSamples()
    {
    }

    public void Activate()
    {
    }

    public Task<IList<ISynthOutputDevice>> EnumerateOutputDevices()
    {
        return Task.FromResult<IList<ISynthOutputDevice>>(new List<ISynthOutputDevice>());
    }

    public Task SetOutputDevice(ISynthOutputDevice? device)
    {
        return Task.CompletedTask;
    }

    public Task<ISynthOutputDevice?> GetOutputDevice()
    {
        return Task.FromResult<ISynthOutputDevice?>(null);
    }
}

/// <summary>An external media whose calls the test records.</summary>
internal sealed class NativeSynthTestMediaHandler : IExternalMediaHandler
{
    public readonly List<double> SeekTimes = new();
    public int PlayCalls;
    public int PauseCalls;

    public double BackingTrackDuration { get; set; }
    public double PlaybackRate { get; set; } = 1;
    public double MasterVolume { get; set; } = 1;

    public void SeekTo(double time)
    {
        SeekTimes.Add(time);
    }

    public void Play()
    {
        PlayCalls++;
    }

    public void Pause()
    {
        PauseCalls++;
    }
}

[TestClass]
public class NativeSynthPlayerTests
{
    /// <summary>Four bars of quarter notes at 120 bpm: 8 s.</summary>
    private const string FourBars =
        "\\tempo 120 . 3.3.4 5.3.4 7.3.4 5.3.4 | 3.3.4 5.3.4 7.3.4 5.3.4 | 3.3.4 5.3.4 7.3.4 5.3.4 | 3.3.4 5.3.4 7.3.4 5.3.4";

    /// <summary>One bar of quarter notes at 240 bpm: 1 s.</summary>
    private const string OneShortBar = "\\tempo 240 . 3.3.4 5.3.4 7.3.4 5.3.4";

    [TestMethod]
    public void LoadsAndBecomesReady()
    {
        using var rig = new NativeSynthTestRig();
        rig.Load(FourBars);
        Assert.AreEqual(1, rig.ReadyForPlayback);
        Assert.IsTrue(rig.SoundFontsLoaded >= 1);
        Assert.IsNotNull(rig.Player.LoadedMidiInfo);
        Assert.AreEqual(8000, rig.Player.LoadedMidiInfo!.EndTime, 1);
        Assert.AreEqual(PlayerState.Paused, rig.Player.State);
    }

    [TestMethod]
    public void PlayAdvancesPositionAndProducesAudio()
    {
        using var rig = new NativeSynthTestRig();
        rig.Load(FourBars);
        Assert.IsTrue(rig.Player.Play());
        rig.Loop.RunFor(1000);
        Assert.AreEqual(PlayerState.Playing, rig.Player.State);
        Assert.IsTrue(rig.States.Exists(s => s.State == PlayerState.Playing));
        var time = rig.Player.TimePosition;
        Assert.IsTrue(time > 500 && time < 1500, $"time position {time}");
        Assert.IsTrue(rig.Positions.Count > 5, $"position events {rig.Positions.Count}");
        Assert.IsTrue(rig.Device!.Peak > 0.01, $"peak {rig.Device.Peak}");
    }

    [TestMethod]
    public void Sf3DecodesAndPlays()
    {
        using var rig = new NativeSynthTestRig();
        var failures = new List<Error>();
        rig.Player.SoundFontLoadFailed.On(e => failures.Add(e));
        rig.Load(FourBars, "default.sf3");
        Assert.IsTrue(rig.Player.Play());
        rig.Loop.RunFor(1000);
        Assert.AreEqual(0, failures.Count);
        Assert.IsTrue(rig.Device!.Peak > 0.01, $"peak {rig.Device.Peak}");
    }

    [TestMethod]
    public void PauseHoldsPosition()
    {
        using var rig = new NativeSynthTestRig();
        rig.Load(FourBars);
        rig.Player.Play();
        rig.Loop.RunFor(500);
        rig.Player.Pause();
        rig.Loop.RunUntil(() => rig.Player.State == PlayerState.Paused);
        rig.Loop.RunFor(100);
        var paused = rig.Player.TimePosition;
        rig.Loop.RunFor(500);
        Assert.AreEqual(PlayerState.Paused, rig.Player.State);
        Assert.AreEqual(paused, rig.Player.TimePosition, 1);
        Assert.IsTrue(paused > 200, $"paused at {paused}");
    }

    [TestMethod]
    public void SeekMovesTickAndTime()
    {
        using var rig = new NativeSynthTestRig();
        rig.Load(FourBars);
        rig.Player.TickPosition = 3840;
        Assert.IsTrue(rig.Loop.RunUntil(() => rig.Positions.Exists(p => p.IsSeek && p.CurrentTick == 3840)));
        Assert.AreEqual(3840, rig.Player.TickPosition, 0.5);
        Assert.AreEqual(2000, rig.Player.TimePosition, 1);

        rig.Player.TimePosition = 4000;
        Assert.IsTrue(rig.Loop.RunUntil(() => rig.Positions.Exists(p => p.IsSeek && p.CurrentTick == 7680)));
        Assert.AreEqual(4000, rig.Player.TimePosition, 1);
    }

    [TestMethod]
    public void StopReturnsToStart()
    {
        using var rig = new NativeSynthTestRig();
        rig.Load(FourBars);
        rig.Player.Play();
        rig.Loop.RunFor(500);
        rig.Player.Stop();
        Assert.IsTrue(rig.Loop.RunUntil(() => rig.States.Exists(s => s.State == PlayerState.Paused && s.Stopped)));
        rig.Loop.RunUntil(() => rig.Player.TickPosition == 0);
        Assert.AreEqual(0, rig.Player.TickPosition);
        Assert.AreEqual(PlayerState.Paused, rig.Player.State);
    }

    [TestMethod]
    public void FinishesAtSongEnd()
    {
        using var rig = new NativeSynthTestRig();
        rig.Load(OneShortBar);
        rig.Player.Play();
        Assert.IsTrue(rig.Loop.RunUntil(() => rig.Finished > 0, 5000), "no finished event");
        Assert.AreEqual(1, rig.Finished);
        rig.Loop.RunUntil(() => rig.Player.State == PlayerState.Paused);
        Assert.AreEqual(PlayerState.Paused, rig.Player.State);
    }

    [TestMethod]
    public void DeviceLatencyKeepsPauseAndFinish()
    {
        // 200 ms of device buffer: positions lag the pulled audio, pause and song end still complete
        using var rig = new NativeSynthTestRig(8820);
        rig.Load(OneShortBar);
        rig.Player.Play();
        rig.Loop.RunFor(500);
        rig.Player.Pause();
        Assert.IsTrue(rig.Loop.RunUntil(() => rig.Player.State == PlayerState.Paused));
        rig.Loop.RunFor(100);
        var paused = rig.Player.TimePosition;
        rig.Loop.RunFor(300);
        Assert.AreEqual(paused, rig.Player.TimePosition, 1);
        Assert.IsTrue(paused > 100, $"paused at {paused}");

        rig.Player.Play();
        Assert.IsTrue(rig.Loop.RunUntil(() => rig.Finished > 0, 5000), "no finished event");
        Assert.AreEqual(1, rig.Finished);
        Assert.IsTrue(rig.Positions.TrueForAll(p => p.CurrentTime >= 0));
    }

    [TestMethod]
    public void DestroyReleasesDevice()
    {
        var rig = new NativeSynthTestRig();
        rig.Load(OneShortBar);
        var device = rig.Device!;
        rig.Dispose();
        Assert.IsTrue(device.Disposed);
        Assert.IsFalse(rig.Player.IsReady);
    }

    [TestMethod]
    public void OutputDevicesComeFromTheDevice()
    {
        using var rig = new NativeSynthTestRig();
        rig.Load(OneShortBar);
        var devices = rig.Loop.Await(rig.Player.Output.EnumerateOutputDevices());
        Assert.AreEqual(2, devices.Count);
        Assert.AreEqual("headless", devices[0].DeviceId);
        Assert.IsTrue(devices[0].IsDefault);
        Assert.AreEqual("Second", devices[1].Label);
        Assert.IsFalse(devices[1].IsDefault);

        rig.Loop.Await(rig.Player.Output.SetOutputDevice(devices[1]));
        Assert.AreEqual("second", rig.Device!.Selected!.DeviceId);
        var selected = rig.Loop.Await(rig.Player.Output.GetOutputDevice());
        Assert.AreEqual("second", selected!.DeviceId);
        Assert.AreEqual("Second", selected.Label);

        rig.Loop.Await(rig.Player.Output.SetOutputDevice(null));
        Assert.IsNull(rig.Device.Selected);
        Assert.IsNull(rig.Loop.Await(rig.Player.Output.GetOutputDevice()));
    }

    [TestMethod]
    public void ExternalMediaPlayerFollowsTheHandler()
    {
        var loop = new NativeSynthTestLoop();
        var outputs = new ManagedSynthPlayerOutputFactory(loop.Post, (_, _) => null);
        var media = new ExternalMediaSynthOutput();
        var player = SynthPlayerFactory.CreateExternalPlayer(outputs, media, new Settings());
        var handler = new NativeSynthTestMediaHandler { BackingTrackDuration = 8000 };
        try
        {
            Assert.AreSame(media, player.Output);
            Assert.IsTrue(loop.RunUntil(() => player.IsReady), "player not ready");
            player.LoadMidiFile(NativeSynthTestRig.Midi(FourBars));
            Assert.IsTrue(loop.RunUntil(() => player.IsReadyForPlayback), "not ready for playback");

            // seek: the player moves the media of the handler
            media.Handler = handler;
            player.TimePosition = 1000;
            Assert.IsTrue(loop.RunUntil(() => handler.SeekTimes.Count > 0), "media not seeked");
            Assert.AreEqual(1000, handler.SeekTimes[handler.SeekTimes.Count - 1], 1);

            Assert.IsTrue(player.Play());
            Assert.AreEqual(1, handler.PlayCalls);
            Assert.IsTrue(loop.RunUntil(() => player.State == PlayerState.Playing));
            media.UpdatePosition(2500);
            Assert.IsTrue(loop.RunUntil(() => Math.Abs(player.TimePosition - 2500) < 1),
                $"time position {player.TimePosition}");
            Assert.AreEqual(2500 * 1.92, player.TickPosition, 1);

            player.Pause();
            Assert.IsTrue(loop.RunUntil(() => player.State == PlayerState.Paused));
            Assert.IsTrue(handler.PauseCalls >= 1);
        }
        finally
        {
            player.Destroy();
            loop.RunFor(50);
        }
    }

    [TestMethod]
    public void ExportsChunksOnThePlayersThread()
    {
        using var rig = new NativeSynthTestRig();
        rig.Load(OneShortBar);
        var exporter = SynthPlayerFactory.CreateAudioExporter(rig.Outputs, rig.Player);
        AssertExport(rig.Loop, exporter, new AudioExportOptions());
        exporter.Destroy();
    }

    [TestMethod]
    public void ExportsChunksOnAnOwnThread()
    {
        var loop = new NativeSynthTestLoop();
        var outputs = new ManagedSynthPlayerOutputFactory(loop.Post, (_, _) => null);
        var exporter = SynthPlayerFactory.CreateAudioExporter(outputs, null);
        var options = new AudioExportOptions();
        options.SoundFonts = new List<Uint8Array> { NativeSynthTestRig.SoundFont() };
        AssertExport(loop, exporter, options);
        exporter.Destroy();
    }

    [TestMethod]
    public void BackingTrackPlayerFollowsTheMedia()
    {
        var loop = new NativeSynthTestLoop();
        var outputs = new ManagedSynthPlayerOutputFactory(loop.Post, (_, _) => null);
        // the media (5 s) is shorter than the song (8 s)
        var media = new NativeSynthTestBackingTrackOutput { BackingTrackDuration = 5000 };
        var settings = new Settings();
        var player = SynthPlayerFactory.CreateExternalPlayer(outputs, media, settings, media.MediaEnded);
        var states = new List<PlayerStateChangedEventArgs>();
        var positions = new List<PositionChangedEventArgs>();
        var finished = 0;
        var soundFontsLoaded = 0;
        player.StateChanged.On(e => states.Add(e));
        player.PositionChanged.On(e => positions.Add(e));
        player.Finished.On(() => finished++);
        player.SoundFontLoaded.On(() => soundFontsLoaded++);
        try
        {
            // load: no sound font is needed to play along a backing track
            Assert.AreEqual(settings.Player.BufferTimeInMilliseconds, media.OpenedWithBufferTime);
            Assert.AreSame(media, player.Output);
            Assert.IsTrue(loop.RunUntil(() => player.IsReady), "player not ready");
            player.LoadMidiFile(NativeSynthTestRig.Midi(FourBars));
            Assert.IsTrue(loop.RunUntil(() => player.IsReadyForPlayback), "not ready for playback");
            Assert.AreEqual(1, soundFontsLoaded);
            Assert.AreEqual(8000, player.LoadedMidiInfo!.EndTime, 1);

            // play: the position follows the media time (4 bars at 120 bpm: 1920 ticks per second)
            Assert.IsTrue(player.Play());
            Assert.AreEqual(1, media.PlayCalls);
            Assert.IsTrue(loop.RunUntil(() => player.State == PlayerState.Playing));
            foreach (var time in new[] { 1000.0, 2500.0 })
            {
                media.SimulateTime(time);
                Assert.IsTrue(loop.RunUntil(() => Math.Abs(player.TimePosition - time) < 1),
                    $"time position {player.TimePosition}, media {time}");
                Assert.AreEqual(time * 1.92, player.TickPosition, 1);
            }

            Assert.IsTrue(positions.Exists(p => Math.Abs(p.CurrentTime - 2500) < 1));

            // seek: the player moves the media
            player.TimePosition = 4000;
            Assert.IsTrue(loop.RunUntil(() => media.SeekTimes.Count > 0), "media not seeked");
            Assert.AreEqual(4000, media.SeekTimes[media.SeekTimes.Count - 1], 1);
            media.SimulateTime(4000);
            Assert.IsTrue(loop.RunUntil(() => Math.Abs(player.TickPosition - 7680) < 1));

            // pause: the media pauses and the position holds
            player.Pause();
            Assert.IsTrue(loop.RunUntil(() => player.State == PlayerState.Paused));
            Assert.IsTrue(media.PauseCalls >= 1);
            loop.RunFor(100);
            Assert.AreEqual(4000, player.TimePosition, 1);

            // media end before the song end: stop at the start, without a finished event
            Assert.IsTrue(player.Play());
            Assert.IsTrue(loop.RunUntil(() => player.State == PlayerState.Playing));
            media.SimulateTime(5000);
            var pausesBeforeEnd = media.PauseCalls;
            media.MediaEnded.Trigger();
            Assert.IsTrue(loop.RunUntil(() => states.Exists(s => s.State == PlayerState.Paused && s.Stopped)),
                "media end did not stop");
            Assert.IsTrue(loop.RunUntil(() => player.TickPosition == 0));
            Assert.AreEqual(PlayerState.Paused, player.State);
            Assert.IsTrue(media.PauseCalls > pausesBeforeEnd);
            Assert.IsTrue(loop.RunUntil(() => media.SeekTimes[media.SeekTimes.Count - 1] == 0),
                $"media seeked to {media.SeekTimes[media.SeekTimes.Count - 1]}");
            loop.RunFor(100);
            Assert.AreEqual(0, finished);
        }
        finally
        {
            player.Destroy();
            loop.RunFor(50);
        }
    }

    [TestMethod]
    public void BackingTrackPlayerFinishesWithTheSong()
    {
        var loop = new NativeSynthTestLoop();
        var outputs = new ManagedSynthPlayerOutputFactory(loop.Post, (_, _) => null);
        var media = new NativeSynthTestBackingTrackOutput { BackingTrackDuration = 1500 };
        var player = SynthPlayerFactory.CreateExternalPlayer(outputs, media, new Settings(), media.MediaEnded);
        var finished = 0;
        player.Finished.On(() => finished++);
        try
        {
            Assert.IsTrue(loop.RunUntil(() => player.IsReady), "player not ready");
            player.LoadMidiFile(NativeSynthTestRig.Midi(OneShortBar));
            Assert.IsTrue(loop.RunUntil(() => player.IsReadyForPlayback), "not ready for playback");
            Assert.IsTrue(player.Play());
            media.SimulateTime(500);
            media.SimulateTime(1100);
            Assert.IsTrue(loop.RunUntil(() => finished > 0, 5000), "no finished event");
            Assert.AreEqual(1, finished);
            Assert.IsTrue(loop.RunUntil(() => player.State == PlayerState.Paused));
            Assert.IsTrue(media.PauseCalls >= 1);
        }
        finally
        {
            player.Destroy();
            loop.RunFor(50);
        }
    }

    [TestMethod]
    public void PlayerClockTicksOnThePostingThreadUntilStopped()
    {
        var loop = new NativeSynthTestLoop();
        var outputs = new ManagedSynthPlayerOutputFactory(loop.Post, (_, _) => null);
        var clock = outputs.CreateClock();
        var uiThread = System.Environment.CurrentManagedThreadId;
        var threads = new List<int>();

        var before = clock.Now();
        clock.StartTicking(20, () => threads.Add(System.Environment.CurrentManagedThreadId));
        Assert.IsTrue(loop.RunUntil(() => threads.Count >= 3), "no ticks");
        Assert.IsTrue(threads.TrueForAll(t => t == uiThread), "a tick ran off the UI thread");
        Assert.IsTrue(clock.Now() - before >= 40, $"clock advanced {clock.Now() - before} ms");

        // ticks posted but not yet run when the clock stops are dropped
        System.Threading.Thread.Sleep(100);
        clock.StopTicking();
        var count = threads.Count;
        loop.RunFor(150);
        Assert.AreEqual(count, threads.Count);

        // a restart ticks with the new callback only
        var restarted = 0;
        clock.StartTicking(20, () => restarted++);
        Assert.IsTrue(loop.RunUntil(() => restarted >= 2), "no ticks after the restart");
        clock.StopTicking();
        Assert.AreEqual(count, threads.Count);
    }

    [TestMethod]
    public void SynthesisThreadClockAgreesWithThePlayerClock()
    {
        var loop = new NativeSynthTestLoop();
        var outputs = new ManagedSynthPlayerOutputFactory(loop.Post, (_, _) => null);
        var uiClock = outputs.CreateClock();
        var output = (ManagedSynthPlayerOutput)outputs.CreateAudioOutput(new Settings());
        try
        {
            var threadClock = output.Output.Worker.Handler.Clock;
            Assert.IsNotNull(threadClock, "the synthesis thread gives its handler no clock");
            for (var i = 0; i < 20; i++)
            {
                var before = uiClock.Now();
                var onThread = double.NaN;
                var reader = new System.Threading.Thread(() => onThread = threadClock!.Now());
                reader.Start();
                reader.Join();
                var after = uiClock.Now();
                Assert.IsTrue(onThread >= before - 1 && onThread <= after + 1,
                    $"thread clock {onThread} outside the UI clock's {before}..{after}");
            }

            // both read Stopwatch time in milliseconds
            var stopwatchMs = Stopwatch.GetTimestamp() * 1000.0 / Stopwatch.Frequency;
            Assert.AreEqual(stopwatchMs, threadClock!.Now(), 1);
        }
        finally
        {
            output.Destroy();
        }
    }

    [TestMethod]
    public void MediaPlayersWithSynthesizerGetTheDefaultSoundFontOnceHeld()
    {
        Assert.AreEqual(1, DefaultSoundFontLoads(PlayerMode.EnabledBackingTrackWithSynthesizer));
        Assert.AreEqual(1, DefaultSoundFontLoads(PlayerMode.EnabledExternalMediaWithSynthesizer));
        Assert.AreEqual(0, DefaultSoundFontLoads(PlayerMode.EnabledBackingTrack));
        Assert.AreEqual(0, DefaultSoundFontLoads(PlayerMode.EnabledExternalMedia));
    }

    [TestMethod]
    public void EnablingTheSynthesizerOfAMediaPlayerLoadsTheDefaultSoundFontOnce()
    {
        var loop = new NativeSynthTestLoop();
        var outputs = new ManagedSynthPlayerOutputFactory(loop.Post, (_, _) => null);
        var settings = new Settings();
        settings.Player.PlayerMode = PlayerMode.EnabledExternalMedia;
        var reads = 0;
        var player = (SynthPlayerAdapter)MediaPlayerSoundFont.LoadWhenReady(
            SynthPlayerFactory.CreateExternalPlayer(outputs, new ExternalMediaSynthOutput(), settings),
            settings, loop.Post, () =>
            {
                reads++;
                return NativeSynthTestRig.SoundFont();
            });
        var loaded = 0;
        player.SoundFontLoaded.On(() => loaded++);
        try
        {
            loop.RunFor(100);
            Assert.AreEqual(0, reads, "a disabled synthesizer needs no sound font");
            player.IsSynthesizerEnabled = true;
            Assert.IsTrue(loop.RunUntil(() => loaded > 0), "no sound font loaded");
            player.IsSynthesizerEnabled = false;
            player.IsSynthesizerEnabled = true;
            loop.RunFor(100);
            Assert.AreEqual(1, reads);
        }
        finally
        {
            player.Destroy();
            loop.RunFor(50);
        }
    }

    /// <summary>The sound fonts loaded into a media player created as the .NET facade creates it.</summary>
    private static int DefaultSoundFontLoads(PlayerMode mode)
    {
        var loop = new NativeSynthTestLoop();
        var outputs = new ManagedSynthPlayerOutputFactory(loop.Post, (_, _) => null);
        var settings = new Settings();
        settings.Player.PlayerMode = mode;
        var reads = 0;
        var player = MediaPlayerSoundFont.LoadWhenReady(
            SynthPlayerFactory.CreateExternalPlayer(outputs, new ExternalMediaSynthOutput(), settings),
            settings, loop.Post, () =>
            {
                reads++;
                return NativeSynthTestRig.SoundFont();
            });
        var loaded = 0;
        player.SoundFontLoaded.On(() => loaded++);
        try
        {
            Assert.IsTrue(player.IsReady, "a media player is ready when created");
            Assert.AreEqual(0, reads, "the sound font loads before the caller holds the player");
            if (mode == PlayerMode.EnabledBackingTrackWithSynthesizer ||
                mode == PlayerMode.EnabledExternalMediaWithSynthesizer)
            {
                Assert.IsTrue(loop.RunUntil(() => loaded > 0), "no sound font loaded");
            }

            loop.RunFor(100);
            Assert.AreEqual(reads, loaded);
            return loaded;
        }
        finally
        {
            player.Destroy();
            loop.RunFor(50);
        }
    }

    [TestMethod]
    public void BackingTrackPlayerMovesBetweenMediaUpdatesUntilDestroyed()
    {
        var loop = new NativeSynthTestLoop();
        var outputs = new ManagedSynthPlayerOutputFactory(loop.Post, (_, _) => null);
        var media = new NativeSynthTestBackingTrackOutput { BackingTrackDuration = 8000 };
        var player = SynthPlayerFactory.CreateExternalPlayer(outputs, media, new Settings());
        var positions = new List<double>();
        player.PositionChanged.On(e => positions.Add(e.CurrentTime));
        Assert.IsTrue(loop.RunUntil(() => player.IsReady), "player not ready");
        player.LoadMidiFile(NativeSynthTestRig.Midi(FourBars));
        Assert.IsTrue(loop.RunUntil(() => player.IsReadyForPlayback), "not ready for playback");
        Assert.IsTrue(player.Play());
        media.SimulateTime(10);

        // without further media updates the position follows the media on the clock's ticks
        var afterUpdate = positions.Count;
        Assert.IsTrue(loop.RunUntil(() => positions.Count >= afterUpdate + 2), "no positions between updates");
        Assert.IsTrue(positions[^1] > 10, $"position {positions[^1]}");

        player.Destroy();
        var count = positions.Count;
        loop.RunFor(200);
        Assert.AreEqual(count, positions.Count);
    }

    [TestMethod]
    public void CreateWithAudioDeviceOpensTheDevice()
    {
        var loop = new NativeSynthTestLoop();
        NativeSynthHeadlessDevice? device = null;
        var settings = new Settings();
        settings.Player.PlayerMode = PlayerMode.EnabledSynthesizer;
        var player = AlphaTab.Synth.AlphaSynth.CreateWithAudioDevice(settings, (sink, sampleRate) =>
        {
            device = new NativeSynthHeadlessDevice(sink, sampleRate);
            return device;
        }, loop.Post);
        try
        {
            Assert.IsNotNull(device, "device not opened");
            Assert.IsTrue(loop.RunUntil(() => player.IsReady), "player not ready");
            player.LoadSoundFont(NativeSynthTestRig.SoundFont(), false);
            player.LoadMidiFile(NativeSynthTestRig.Midi(OneShortBar));
            Assert.IsTrue(loop.RunUntil(() => player.IsReadyForPlayback), "not ready for playback");
            Assert.IsTrue(player.Play());
            Assert.IsTrue(loop.RunUntil(() => device!.Peak > 0.01), "the device does not play the song");

            var devices = loop.Await(player.EnumerateOutputDevices());
            Assert.AreEqual(2, devices.Count);
            loop.Await(player.SetOutputDevice(devices[1]));
            Assert.AreEqual("second", device!.Selected!.DeviceId);
            Assert.AreEqual("second", loop.Await(player.GetOutputDevice())!.DeviceId);
        }
        finally
        {
            player.Destroy();
            loop.RunFor(50);
        }

        Assert.IsTrue(device!.Disposed);
    }

    [TestMethod]
    public void CreateWithPlatformOutputRendersSilentlyAndExports()
    {
        var loop = new NativeSynthTestLoop();
        var previous = SynchronizationContext.Current;
        SynchronizationContext.SetSynchronizationContext(new NativeSynthTestContext(loop));
        IAlphaSynth player;
        try
        {
            var settings = new Settings();
            settings.Player.PlayerMode = PlayerMode.EnabledAutomatic;
            player = AlphaTab.Synth.AlphaSynth.CreateWithPlatformOutput(settings);
        }
        finally
        {
            SynchronizationContext.SetSynchronizationContext(previous);
        }

        try
        {
            Assert.IsTrue(loop.RunUntil(() => player.IsReady), "player not ready");
            Assert.AreEqual(0, loop.Await(player.EnumerateOutputDevices()).Count);
            // the export uses the loaded sound font
            player.LoadSoundFont(NativeSynthTestRig.SoundFont(), false);
            player.LoadMidiFile(NativeSynthTestRig.Midi(OneShortBar));
            Assert.IsTrue(loop.RunUntil(() => player.IsReadyForPlayback), "not ready for playback");

            var exporter = player.CreateAudioExporter();
            AssertExport(loop, exporter, new AudioExportOptions());
            exporter.Destroy();
        }
        finally
        {
            player.Destroy();
            loop.RunFor(50);
        }
    }

    [TestMethod]
    public void CreateWithPlatformOutputWorksWithoutUiThread()
    {
        // the events are raised on the synthesis threads; the loop only waits
        var loop = new NativeSynthTestLoop();
        var previous = SynchronizationContext.Current;
        SynchronizationContext.SetSynchronizationContext(null);
        try
        {
            var settings = new Settings();
            settings.Player.PlayerMode = PlayerMode.EnabledAutomatic;
            var player = AlphaTab.Synth.AlphaSynth.CreateWithPlatformOutput(settings);
            try
            {
                Assert.IsTrue(loop.RunUntil(() => player.IsReady), "player not ready");
                player.LoadSoundFont(NativeSynthTestRig.SoundFont(), false);
                player.LoadMidiFile(NativeSynthTestRig.Midi(OneShortBar));
                Assert.IsTrue(loop.RunUntil(() => player.IsReadyForPlayback), "not ready for playback");

                var exporter = player.CreateAudioExporter();
                AssertExport(loop, exporter, new AudioExportOptions());
                exporter.Destroy();
            }
            finally
            {
                player.Destroy();
            }
        }
        finally
        {
            SynchronizationContext.SetSynchronizationContext(previous);
        }
    }

    [TestMethod]
    public void HandlerWithoutUiThreadLoadsThenThrows()
    {
        var loop = new NativeSynthTestLoop();
        var previous = SynchronizationContext.Current;
        SynchronizationContext.SetSynchronizationContext(null);
        try
        {
            var settings = new Settings();
            settings.Player.PlayerMode = PlayerMode.EnabledAutomatic;
            var player = AlphaTab.Synth.AlphaSynth.CreateWithPlatformOutput(settings);
            try
            {
                try
                {
                    player.Ready.On(() =>
                    {
                        player.LoadSoundFont(NativeSynthTestRig.SoundFont(), false);
                        player.LoadMidiFile(NativeSynthTestRig.Midi(OneShortBar));
                        throw new InvalidOperationException("handler failed");
                    });
                }
                catch (InvalidOperationException)
                {
                    // the player was ready already, so the handler ran here
                }

                Assert.IsTrue(loop.RunUntil(() => player.IsReadyForPlayback), "not ready for playback");
            }
            finally
            {
                player.Destroy();
            }
        }
        finally
        {
            SynchronizationContext.SetSynchronizationContext(previous);
        }
    }

    [TestMethod]
    public void CreateWithPlatformOutputRejectsModesWithoutOutput()
    {
        var settings = new Settings();
        settings.Player.PlayerMode = PlayerMode.EnabledBackingTrack;
        Assert.ThrowsExactly<AlphaTabError>(() => AlphaTab.Synth.AlphaSynth.CreateWithPlatformOutput(settings));
        settings.Player.PlayerMode = PlayerMode.Disabled;
        Assert.ThrowsExactly<AlphaTabError>(() => AlphaTab.Synth.AlphaSynth.CreateWithPlatformOutput(settings));
    }

    private static void AssertExport(NativeSynthTestLoop loop, IAudioExporterWorker exporter,
        AudioExportOptions options)
    {
        options.SampleRate = 44100;
        loop.Await(exporter.Initialize(options, NativeSynthTestRig.Midi(OneShortBar),
            new List<BackingTrackSyncPoint>(), new AlphaTab.Collections.ValueTypeMap<double, double>()));
        var chunk = loop.Await(exporter.Render(500));
        Assert.IsNotNull(chunk);
        // chunks are rendered in whole synthesis blocks of 128 frames
        Assert.AreEqual(22050, chunk!.Samples.Length / 2, 128);
        Assert.AreEqual(0, chunk.CurrentTime);
        Assert.AreEqual(1000, chunk.EndTime, 1);
        // alphaTab's currentTick is the tick after the chunk: 500 ms at 240 bpm = 1920 ticks
        Assert.AreEqual(1920, chunk.CurrentTick, 12);
        var peak = 0.0;
        for (var i = 0; i < chunk.Samples.Length; i++)
        {
            peak = Math.Max(peak, Math.Abs(chunk.Samples[i]));
        }

        Assert.IsTrue(peak > 0.01, $"peak {peak}");
        var chunks = 0;
        AudioExportChunk? next;
        while ((next = loop.Await(exporter.Render(500))) != null)
        {
            if (chunks == 0)
            {
                Assert.AreEqual(500, next.CurrentTime, 3);
            }

            chunks++;
            Assert.IsTrue(chunks < 20, "export does not end");
        }

        Assert.IsTrue(chunks >= 1, "song end reached early");
    }
}
