using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using AlphaTab.AlphaSynth.Platform.Windows;
using AlphaTab.Core.EcmaScript;
using AlphaTab.Importer;
using AlphaTab.Model;
using AlphaTab.Synth;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using NAudio.Wave;

namespace AlphaTab.Avalonia.Test;

/// <summary>
/// The NAudio 3 backing-track output with players that are pulled by the test: volume, reported time,
/// pause state across device changes, media end and shutdown order.
/// </summary>
[TestClass]
public class BackingTrackOutputTests
{
    public TestContext TestContext { get; set; } = null!;

    private const int SampleRate = 44100;
    private const int LatencyMs = 100;

    private readonly List<string> _log = new();
    private FakeBackend _backend = null!;
    private WavePlayerBackingTrackOutput _output = null!;
    private List<double> _times = null!;
    private int _mediaEnded;
    private List<Exception> _errors = null!;

    [TestInitialize]
    public void SetUp()
    {
        _log.Clear();
        _backend = new FakeBackend(_log);
        _times = new List<double>();
        _errors = new List<Exception>();
        _mediaEnded = 0;
        _output = new WavePlayerBackingTrackOutput(_backend, action => action(), _errors.Add);
        _output.TimeUpdate.On(t =>
        {
            lock (_times)
            {
                _times.Add(t);
            }
        });
        _output.MediaEnded.On(() => _mediaEnded++);
        _output.LoadBackingTrack(new BackingTrack { RawAudioFile = new Uint8Array(Wav(seconds: 1, level: 0.5f)) });
    }

    [TestCleanup]
    public void TearDown()
    {
        _output.Dispose();
    }

    private static byte[] Wav(double seconds, float level)
    {
        var stream = new MemoryStream();
        using (var writer = new WaveFileWriter(stream, WaveFormat.CreateIeeeFloatWaveFormat(SampleRate, 2)))
        {
            var samples = Enumerable.Repeat(level, (int)(seconds * SampleRate) * 2).ToArray();
            writer.WriteSamples(samples, 0, samples.Length);
        }

        return stream.ToArray();
    }

    private FakePlayer Player => _backend.Players.Last();

    private double LastTime()
    {
        lock (_times)
        {
            return _times.Last();
        }
    }

    [TestMethod]
    public void VolumeIsAppliedToTheSamples()
    {
        _output.MasterVolume = 0.5;
        _output.Play();
        var samples = Player.PullSamples(1024);
        Assert.IsTrue(samples.All(s => System.Math.Abs(s - 0.25f) < 1e-6), "0.5 × 0.5");
        Assert.AreEqual(1f, Player.Volume, "the player's own volume is not used");
    }

    [TestMethod]
    public void TimeFollowsTheReaderMinusTheLatency()
    {
        _output.SeekTo(500);
        _output.Pause();
        Assert.AreEqual(500, LastTime(), 0.1, "paused: the reader position");

        _output.Play();
        Player.PullSamples((int)(0.2 * SampleRate) * 2);
        var watch = Stopwatch.StartNew();
        while (System.Math.Abs(LastTime() - (700 - LatencyMs)) > 1 && watch.ElapsedMilliseconds < 2000)
        {
            Thread.Sleep(10);
        }

        Assert.AreEqual(700 - LatencyMs, LastTime(), 1, "playing: what was pulled minus the device latency");
    }

    [TestMethod]
    public void ChangingTheDeviceKeepsThePauseState()
    {
        var device = new OutputDevice("second");
        _output.Play();
        _output.Pause();
        _output.SetOutputDevice(device).Wait();
        Assert.AreEqual(2, _backend.Players.Count);
        Assert.IsTrue(_backend.Players[0].IsDisposed);
        Assert.AreEqual("second", Player.DeviceId);
        Assert.AreNotEqual(PlaybackState.Playing, Player.PlaybackState, "a paused track stays paused");

        _output.Play();
        _output.SetOutputDevice(null).Wait();
        Assert.IsNull(Player.DeviceId);
        Assert.AreEqual(PlaybackState.Playing, Player.PlaybackState, "a playing track keeps playing");
    }

    [TestMethod]
    public void TheEndOfTheMediaIsReportedAndPlayStartsAgain()
    {
        _output.Play();
        while (Player.PullSamples(4096).Length > 0)
        {
        }

        Assert.AreEqual(1, _mediaEnded);
        _output.SeekTo(0);
        _output.Play();
        Assert.AreEqual(2, _backend.Players.Count, "a player stopped by the media end is opened again");
        Assert.AreEqual(PlaybackState.Playing, Player.PlaybackState);
        Assert.AreEqual(0, _errors.Count);
    }

    [TestMethod]
    public void ThePlayerStopsBeforeItsReaderIsClosed()
    {
        _output.Play();
        _output.Dispose();
        CollectionAssert.AreEqual(new[] { "player disposed", "reader disposed" }, _log.ToArray());
    }

    [TestMethod]
    public void UnsupportedFilesAreReported()
    {
        _output.LoadBackingTrack(new BackingTrack { RawAudioFile = new Uint8Array(new byte[] { 1, 2, 3, 4 }) });
        Assert.AreEqual(1, _errors.Count);
        Assert.AreEqual(AlphaTabErrorType.BackingTrack, ((AlphaTabError)_errors[0]).Type);
        Assert.AreEqual(0, _output.BackingTrackDuration);
    }

    [TestMethod]
    public void OggVorbisTracksOfGuitarPro8AreDecodedOffTheUiThread()
    {
        var posted = new BlockingCollection<Action>();
        var errors = new List<Exception>();
        var backend = new FakeBackend(_log);
        using var output = new WavePlayerBackingTrackOutput(backend, posted.Add, errors.Add);
        var file = System.IO.Path.Combine(AppContext.BaseDirectory, "TestData", "canon-audio-track.gp");
        var score = ScoreLoader.LoadScoreFromBytes(new Uint8Array(File.ReadAllBytes(file)));

        output.LoadBackingTrack(score.BackingTrack!);
        Assert.AreEqual(0, output.BackingTrackDuration, "decoding");
        output.SeekTo(20000);
        output.Play();
        Assert.AreEqual(0, backend.Players.Count);

        Assert.IsTrue(posted.TryTake(out var decoded, 30000), "the decoded track is posted to the UI thread");
        decoded();
        Assert.AreEqual(0, errors.Count);
        // 2 596 864 stereo frames at 8 kHz
        Assert.AreEqual(324608, output.BackingTrackDuration, 1);
        var player = backend.Players.Single();
        Assert.AreEqual(PlaybackState.Playing, player.PlaybackState, "play before the track was ready");
        Assert.AreEqual(8000, player.OutputWaveFormat.SampleRate);
        Assert.AreEqual(2, player.OutputWaveFormat.Channels);

        var second = player.PullSamples(8000 * 2);
        var rms = System.Math.Sqrt(second.Average(s => (double)s * s));
        TestContext.WriteLine($"rms of the second after 20 s: {rms:0.0000}");
        Assert.IsGreaterThan(0.01, rms, "the guitar plays at 20 s");
    }

    private sealed class OutputDevice : ISynthOutputDevice
    {
        public OutputDevice(string id)
        {
            DeviceId = id;
        }

        public string DeviceId { get; }
        public string Label => DeviceId;
        public bool IsDefault => false;
    }

    private sealed class FakeBackend : IWavePlayerBackend
    {
        private readonly List<string> _log;

        public FakeBackend(List<string> log)
        {
            _log = log;
        }

        public List<FakePlayer> Players { get; } = new();

        public IWavePlayer OpenPlayer(string? deviceId)
        {
            var player = new FakePlayer(deviceId, _log);
            Players.Add(player);
            return player;
        }

        public IList<ISynthOutputDevice> EnumerateDevices()
        {
            return new List<ISynthOutputDevice>();
        }

        public WaveStream OpenReader(Stream data)
        {
            return new LoggingReader(new WaveFileReader(data), _log);
        }
    }

    /// <summary>A player pulled by the test, with a fixed latency.</summary>
    private sealed class FakePlayer : IWavePlayer, IWaveLatency
    {
        private readonly List<string> _log;
        private IWaveProvider? _source;

        public FakePlayer(string? deviceId, List<string> log)
        {
            DeviceId = deviceId;
            _log = log;
        }

        public string? DeviceId { get; }
        public bool IsDisposed { get; private set; }
        public PlaybackState PlaybackState { get; private set; }
        public float Volume { get; set; } = 1;
        public WaveFormat OutputWaveFormat => _source!.WaveFormat;
        public TimeSpan AverageLatency => TimeSpan.FromMilliseconds(LatencyMs);
        public TimeSpan CurrentLatency => AverageLatency;
        public event EventHandler<StoppedEventArgs>? PlaybackStopped;

        public void Init(IWaveProvider waveProvider)
        {
            _source = waveProvider;
        }

        public void Play()
        {
            PlaybackState = PlaybackState.Playing;
        }

        public void Pause()
        {
            PlaybackState = PlaybackState.Paused;
        }

        public void Stop()
        {
            PlaybackState = PlaybackState.Stopped;
        }

        /// <summary>Pulls up to <paramref name="count"/> float samples; at the end the player stops.</summary>
        public float[] PullSamples(int count)
        {
            var bytes = new byte[count * 4];
            var read = _source!.Read(bytes);
            if (read == 0)
            {
                PlaybackState = PlaybackState.Stopped;
                PlaybackStopped?.Invoke(this, new StoppedEventArgs());
                return System.Array.Empty<float>();
            }

            var samples = new float[read / 4];
            Buffer.BlockCopy(bytes, 0, samples, 0, read);
            return samples;
        }

        public void Dispose()
        {
            IsDisposed = true;
            _log.Add("player disposed");
        }
    }

    private sealed class LoggingReader : WaveStream
    {
        private readonly WaveStream _inner;
        private readonly List<string> _log;

        public LoggingReader(WaveStream inner, List<string> log)
        {
            _inner = inner;
            _log = log;
        }

        public override WaveFormat WaveFormat => _inner.WaveFormat;
        public override long Length => _inner.Length;

        public override long Position
        {
            get => _inner.Position;
            set => _inner.Position = value;
        }

        public override int Read(byte[] buffer, int offset, int count)
        {
            return _inner.Read(buffer, offset, count);
        }

        public override int Read(Span<byte> buffer)
        {
            return _inner.Read(buffer);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                _log.Add("reader disposed");
                _inner.Dispose();
            }

            base.Dispose(disposing);
        }
    }
}
