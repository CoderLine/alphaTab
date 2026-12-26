using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.AlphaSynth.Player;
using AlphaTab.Core.EcmaScript;
using AlphaTab.Synth;
using AlphaTab.Synth.Player;

namespace AlphaTab.Platform.CSharp;

/// <summary>
/// The .NET <see cref="ISynthPlayerOutput"/>: a <see cref="ManagedThreadSynthOutput"/> plus, for
/// synthesized playback, the <see cref="ISynthAudioDevice"/> pulling from its ring. Device selection
/// goes to the device; without one the output has no devices.
/// </summary>
internal sealed class ManagedSynthPlayerOutput : ISynthPlayerOutput
{
    private readonly ManagedThreadSynthOutput _output;
    private ISynthAudioDevice? _device;

    public ManagedSynthPlayerOutput(ManagedThreadSynthOutput output, ISynthAudioDevice? device)
    {
        _output = output;
        _device = device;
    }

    public ManagedThreadSynthOutput Output => _output;

    public double SampleRate => _output.SampleRate;

    public Action<AlphaSynthWorkerMessage>? OnMessage
    {
        get => _output.OnMessage;
        set => _output.OnMessage = value;
    }

    public void SendMessage(AlphaSynthWorkerMessage msg, IList<ArrayBuffer> transfer)
    {
        _output.SendMessage(msg, transfer);
    }

    public void Activate()
    {
        _output.Activate();
    }

    public async Task<IList<SynthOutputDevice>> EnumerateOutputDevices()
    {
        var device = _device;
        if (device == null)
        {
            return await _output.EnumerateOutputDevices();
        }

        var result = new List<SynthOutputDevice>();
        foreach (var d in await device.EnumerateOutputDevices())
        {
            result.Add(ToSynthOutputDevice(d));
        }

        return result;
    }

    public Task SetOutputDevice(SynthOutputDevice? device)
    {
        var d = _device;
        if (d == null)
        {
            return _output.SetOutputDevice(device);
        }

        return d.SetOutputDevice(device == null ? null : new SynthPlayerOutputDevice(device));
    }

    public async Task<SynthOutputDevice?> GetOutputDevice()
    {
        var device = _device;
        if (device == null)
        {
            return await _output.GetOutputDevice();
        }

        var selected = await device.GetOutputDevice();
        return selected == null ? null : ToSynthOutputDevice(selected);
    }

    /// <summary>Stops the device, then the synthesis thread.</summary>
    public void Destroy()
    {
        _device?.Dispose();
        _device = null;
        _output.Dispose();
    }

    private static SynthOutputDevice ToSynthOutputDevice(ISynthOutputDevice device)
    {
        return new SynthOutputDevice(device.DeviceId, device.Label, device.IsDefault);
    }
}

/// <summary>
/// Creates the synthesizer outputs on .NET: synthesis threads (<see cref="ManagedThreadSynthOutput"/>)
/// whose replies are posted to the UI thread, with an <see cref="ISynthAudioDevice"/> for synthesized
/// playback.
/// </summary>
internal sealed class ManagedSynthPlayerOutputFactory : ISynthPlayerOutputFactory
{
    /// <summary>The sample rate synthesized playback renders and the device plays at.</summary>
    public const int SampleRate = 44100;

    /// <summary>Ring size of outputs nobody plays; they only carry the control messages.</summary>
    private const double SilentBufferTimeMilliseconds = 100;

    private readonly Action<Action> _postToMain;
    private readonly Func<SynthAudioSink, int, ISynthAudioDevice?> _openDevice;

    /// <param name="postToMain">Runs an action on the UI thread, asynchronously.</param>
    /// <param name="openDevice">Opens the audio device pulling from a ring at a sample rate
    /// (<c>null</c>: the player renders but nothing plays).</param>
    public ManagedSynthPlayerOutputFactory(Action<Action> postToMain,
        Func<SynthAudioSink, int, ISynthAudioDevice?> openDevice)
    {
        _postToMain = postToMain;
        _openDevice = openDevice;
    }

    public ISynthPlayerOutput CreateAudioOutput(Settings settings)
    {
        var output = new ManagedThreadSynthOutput(SampleRate, settings.Player.BufferTimeInMilliseconds,
            _postToMain);
        ISynthAudioDevice? device;
        try
        {
            device = _openDevice(output.Sink, SampleRate);
        }
        catch
        {
            output.Dispose();
            throw;
        }

        return new ManagedSynthPlayerOutput(output, device);
    }

    public ISynthPlayerOutput CreateSilentOutput(double sampleRate)
    {
        return new ManagedSynthPlayerOutput(
            new ManagedThreadSynthOutput(sampleRate, SilentBufferTimeMilliseconds, _postToMain), null);
    }

    public AlphaTab.Synth.ISynthOutput CreateOutputView(TimelinePlayerOutput host)
    {
        return new SynthPlayerOutputView(host);
    }

    public IPlayerClock CreateClock()
    {
        return new ManagedPlayerClock(_postToMain);
    }
}

/// <summary>
/// The .NET clock of a player following a media: the time of <see cref="StopwatchSynthClock"/>, which
/// the synthesis threads read too, and a timer whose ticks are posted to the UI thread. Start and stop
/// are called on the UI thread; a tick posted before a stop or restart is dropped when it runs.
/// </summary>
internal sealed class ManagedPlayerClock : IPlayerClock
{
    private readonly Action<Action> _postToMain;
    private System.Threading.Timer? _timer;
    private int _generation;

    /// <param name="postToMain">Runs an action on the UI thread, asynchronously.</param>
    public ManagedPlayerClock(Action<Action> postToMain)
    {
        _postToMain = postToMain;
    }

    public double Now()
    {
        return StopwatchSynthClock.Milliseconds();
    }

    public void StartTicking(double intervalMs, Action onTick)
    {
        StopTicking();
        var generation = _generation;
        var period = System.Math.Max(1, (int)System.Math.Round(intervalMs));
        _timer = new System.Threading.Timer(_ => _postToMain(() =>
        {
            if (Volatile.Read(ref _generation) == generation)
            {
                onTick();
            }
        }), null, period, period);
    }

    public void StopTicking()
    {
        Interlocked.Increment(ref _generation);
        _timer?.Dispose();
        _timer = null;
    }
}
