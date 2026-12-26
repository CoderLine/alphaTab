using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Player;
using AlphaTab.Core.EcmaScript;
using SynthAudioSink = AlphaTab.Synth.SynthAudioSink;

namespace AlphaTab.AlphaSynth.Platform
{
    /// <summary>
    /// Main-side <see cref="ISynthOutput"/> for .NET: connects a <see cref="SynthPlayer"/> to a
    /// <see cref="ManagedThreadSynthWorker"/>.
    /// </summary>
    /// <remarks>
    /// <see cref="SendMessage"/> queues the message for the worker thread (thread-safe; ownership of
    /// transferred buffers passes to the worker, nothing is copied). Worker replies are marshalled
    /// with the <c>postToMain</c> callback given to the constructor (e.g. a WPF
    /// <c>Dispatcher.BeginInvoke</c>), so <see cref="OnMessage"/> and therefore every
    /// <see cref="SynthPlayer"/> event run on the thread that callback targets. Replies that arrive
    /// before <see cref="OnMessage"/> is assigned are kept and delivered on assignment.
    /// The audio device reads <see cref="Sink"/>; this class does not open a device.
    /// </remarks>
    internal sealed class ManagedThreadSynthOutput : ISynthOutput, ISynthOutputDevices, IDisposable
    {
        private readonly Action<Action> _postToMain;
        private readonly List<AlphaSynthWorkerMessage> _pending = new();
        private Action<AlphaSynthWorkerMessage>? _onMessage;

        /// <param name="sampleRate">Device sample rate the engine renders at.</param>
        /// <param name="bufferTimeMilliseconds">Audio buffered ahead of the device (ring size).</param>
        /// <param name="postToMain">Runs an action on the main (UI) thread, asynchronously.</param>
        public ManagedThreadSynthOutput(double sampleRate, double bufferTimeMilliseconds, Action<Action> postToMain)
        {
            SampleRate = sampleRate;
            _postToMain = postToMain;
            Worker = new ManagedThreadSynthWorker(sampleRate, bufferTimeMilliseconds, SendToMain);
        }

        /// <summary>The synthesis thread host.</summary>
        public ManagedThreadSynthWorker Worker { get; }

        /// <summary>The ring a device output pulls from.</summary>
        public SynthAudioSink Sink => Worker.Sink;

        /// <inheritdoc />
        public double SampleRate { get; }

        /// <inheritdoc />
        public Action<AlphaSynthWorkerMessage>? OnMessage
        {
            get => _onMessage;
            set
            {
                _onMessage = value;
                if (value == null)
                {
                    return;
                }

                while (_pending.Count > 0 && _onMessage == value)
                {
                    var msg = _pending[0];
                    _pending.RemoveAt(0);
                    value(msg);
                }
            }
        }

        /// <inheritdoc />
        public void SendMessage(AlphaSynthWorkerMessage msg, IList<ArrayBuffer> transfer)
        {
            Worker.Post(msg);
        }

        /// <summary>
        /// Always empty: the audio device is opened by the host application, not by this class.
        /// </summary>
        public Task<IList<SynthOutputDevice>> EnumerateOutputDevices()
        {
            return Task.FromResult<IList<SynthOutputDevice>>(new List<SynthOutputDevice>());
        }

        /// <summary>No-op: device routing is the host application's concern.</summary>
        public Task SetOutputDevice(SynthOutputDevice? device)
        {
            return Task.CompletedTask;
        }

        /// <summary>Always <c>null</c> (system default).</summary>
        public Task<SynthOutputDevice?> GetOutputDevice()
        {
            return Task.FromResult<SynthOutputDevice?>(null);
        }

        /// <summary>No-op: the device output runs independently of the player state.</summary>
        public void Activate()
        {
        }

        /// <summary>Stops the worker thread. Detach the device output first.</summary>
        public void Dispose()
        {
            Worker.Dispose();
        }

        private void SendToMain(AlphaSynthWorkerMessage msg)
        {
            _postToMain(() => Deliver(msg));
        }

        private void Deliver(AlphaSynthWorkerMessage msg)
        {
            var handler = _onMessage;
            if (handler == null || _pending.Count > 0)
            {
                _pending.Add(msg);
                return;
            }

            handler(msg);
        }
    }
}
