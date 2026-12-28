using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Threading;
using AlphaTab.AlphaSynth.Player;
using SynthAudioSink = AlphaTab.Synth.SynthAudioSink;

namespace AlphaTab.AlphaSynth.Platform
{
    /// <summary>
    /// Runs a <see cref="SynthWorkerHandler"/> on a dedicated managed thread, the native counterpart
    /// of the web <c>SynthWorkerHost</c>.
    /// </summary>
    /// <remarks>
    /// <para>
    /// The thread owns the handler and the producer side of its <see cref="SynthAudioSink"/>. It runs
    /// an event loop modelled on a Web Worker: control messages from <see cref="Post"/> (any thread)
    /// are tasks; <see cref="SynthWorkerOutput.ScheduleMicrotask"/> callbacks run after the current
    /// task; <see cref="SynthWorkerOutput.ScheduleTimeout"/> callbacks run after pending messages and
    /// audio signals, so render bursts never hold back control messages. When the audio callback
    /// consumes frames it signals the loop, which forwards the sink's reports to
    /// <see cref="SynthWorkerHandler.OnSamplesPlayed"/> and calls
    /// <see cref="SynthWorkerHandler.RequestRender"/>. The thread sleeps on a
    /// <see cref="ManualResetEventSlim"/> while idle.
    /// </para>
    /// <para>
    /// Messages to the main side go to the <c>sendToMain</c> callback on the worker thread; the
    /// caller marshals them to its UI thread (<see cref="ManagedThreadSynthOutput"/>). Exceptions
    /// thrown by the handler are reported through <see cref="Error"/> and do not stop the thread.
    /// </para>
    /// </remarks>
    internal sealed class ManagedThreadSynthWorker : SynthWorkerOutput, IDisposable
    {
        private readonly Action<AlphaSynthWorkerMessage> _sendToMain;
        private readonly ConcurrentQueue<AlphaSynthWorkerMessage> _messages = new();
        private readonly Queue<Action> _microtasks = new();
        private readonly Queue<Action> _timeouts = new();
        private readonly ManualResetEventSlim _wake = new(false);
        private readonly Thread _thread;
        private readonly double _sampleRate;
        private int _audioSignal;
        private volatile bool _stopped;
        private long _messagesPosted;
        private long _messagesHandled;
        private long _errorCount;

        /// <summary>
        /// Starts the worker thread, which initialises the handler (it replies
        /// <c>alphasynth.ready</c>).
        /// </summary>
        /// <param name="sampleRate">Device sample rate the engine renders at.</param>
        /// <param name="bufferTimeMilliseconds">Ring size, the audio buffered ahead of the device.</param>
        /// <param name="sendToMain">Receives every handler message, on the worker thread.</param>
        public ManagedThreadSynthWorker(double sampleRate, double bufferTimeMilliseconds,
            Action<AlphaSynthWorkerMessage> sendToMain)
        {
            _sampleRate = sampleRate;
            _sendToMain = sendToMain;
            Sink = new SynthAudioSink(sampleRate, bufferTimeMilliseconds);
            Sink.DataConsumed = SignalAudio;
            Handler = new SynthWorkerHandler(new AlphaTab.AlphaSynth.Core.Audio.Ogg.VorbisDecoder())
            {
                Clock = StopwatchSynthClock.Instance
            };
            _thread = new Thread(Run)
            {
                IsBackground = true,
                Name = "alphaSynth worker",
                Priority = ThreadPriority.AboveNormal
            };
            _thread.Start();
        }

        /// <summary>The ring the device output reads from (<see cref="SynthAudioSink.Read"/>).</summary>
        public SynthAudioSink Sink { get; }

        /// <summary>The hosted handler. Only touch it from the worker thread.</summary>
        public SynthWorkerHandler Handler { get; }

        /// <summary>Raised on the worker thread when the handler throws.</summary>
        public event Action<Exception>? Error;

        /// <summary>Control messages posted so far.</summary>
        public long MessagesPosted => Interlocked.Read(ref _messagesPosted);

        /// <summary>Control messages handled so far.</summary>
        public long MessagesHandled => Interlocked.Read(ref _messagesHandled);

        /// <summary>Exceptions thrown by the handler so far.</summary>
        public long ErrorCount => Interlocked.Read(ref _errorCount);

        /// <summary>True when called on the worker thread.</summary>
        public bool IsWorkerThread => Thread.CurrentThread == _thread;

        /// <summary>Queues a control message for the handler. Thread-safe.</summary>
        public void Post(AlphaSynthWorkerMessage message)
        {
            _messages.Enqueue(message);
            Interlocked.Increment(ref _messagesPosted);
            _wake.Set();
        }

        /// <summary>Stops the thread after the current task and waits for it to exit.</summary>
        public void Dispose()
        {
            if (_stopped)
            {
                return;
            }

            _stopped = true;
            Sink.DataConsumed = null;
            _wake.Set();
            if (!IsWorkerThread)
            {
                _thread.Join();
            }
        }

        private void SignalAudio()
        {
            Interlocked.Exchange(ref _audioSignal, 1);
            _wake.Set();
        }

        private void Run()
        {
            try
            {
                Handler.Init(Sink, _sampleRate, this);
            }
            catch (Exception e)
            {
                ReportError(e);
            }

            RunMicrotasks();
            while (!_stopped)
            {
                _wake.Reset();
                var worked = false;

                while (!_stopped && _messages.TryDequeue(out var message))
                {
                    try
                    {
                        Handler.HandleMessage(message);
                    }
                    catch (Exception e)
                    {
                        ReportError(e);
                    }

                    Interlocked.Increment(ref _messagesHandled);
                    RunMicrotasks();
                    worked = true;
                }

                if (Interlocked.Exchange(ref _audioSignal, 0) != 0)
                {
                    DeliverReports();
                    try
                    {
                        Handler.RequestRender();
                    }
                    catch (Exception e)
                    {
                        ReportError(e);
                    }

                    RunMicrotasks();
                    worked = true;
                }

                var due = _timeouts.Count;
                for (var i = 0; i < due && !_stopped; i++)
                {
                    Guard(_timeouts.Dequeue());
                    RunMicrotasks();
                    worked = true;
                }

                if (!worked && !_stopped)
                {
                    _wake.Wait();
                }
            }

            try
            {
                Handler.Destroy();
            }
            catch (Exception e)
            {
                ReportError(e);
            }
        }

        private void DeliverReports()
        {
            while (Sink.TryTakeReport(out var epoch, out var played))
            {
                try
                {
                    Handler.OnSamplesPlayed(epoch, played);
                }
                catch (Exception e)
                {
                    ReportError(e);
                }

                RunMicrotasks();
            }
        }

        private void RunMicrotasks()
        {
            while (_microtasks.Count > 0)
            {
                Guard(_microtasks.Dequeue());
            }
        }

        private void Guard(Action action)
        {
            try
            {
                action();
            }
            catch (Exception e)
            {
                ReportError(e);
            }
        }

        private void ReportError(Exception e)
        {
            Interlocked.Increment(ref _errorCount);
            Error?.Invoke(e);
        }

        void SynthWorkerOutput.SendToMain(AlphaSynthWorkerMessage msg)
        {
            _sendToMain(msg);
        }

        void SynthWorkerOutput.ScheduleMicrotask(Action callback)
        {
            _microtasks.Enqueue(callback);
        }

        void SynthWorkerOutput.ScheduleTimeout(Action callback)
        {
            _timeouts.Enqueue(callback);
        }
    }
}
