using System;
using System.Threading;
using AlphaTab.AlphaSynth.Player;
using AlphaTab.Core.EcmaScript;
using Array = System.Array;
using Math = System.Math;

namespace AlphaTab.AlphaSynth.Platform
{
    /// <summary>
    /// Native <see cref="ISynthAudioSink"/>: a lock-free single-producer single-consumer ring of
    /// interleaved stereo frames between the synthesis thread (producer, <see cref="SynthWorkerHandler"/>)
    /// and the audio callback (consumer, <see cref="Read"/>).
    /// </summary>
    /// <remarks>
    /// <para>
    /// Flush and position semantics match the web <c>PortAudioConsumer</c>: a flush starts a new
    /// epoch; the consumer fades the audio it was about to play over the requested frames (linear,
    /// gain = remaining / total), drops the rest of the old epoch and reports the final frame count
    /// of the faded epoch followed by the new epoch. Only frames handed to the device by
    /// <see cref="Read"/> count as played; underruns output silence and do not advance the count.
    /// </para>
    /// <para>
    /// Device latency: with <see cref="OutputLatencyFrames"/> set, a report of the playing epoch is
    /// held back until the device has pulled that many further frames (silence included), so the
    /// reported count follows what is audible and never decreases within an epoch. The reports of
    /// a flush and of a fade are not delayed: a pause or seek resumes after every frame the device
    /// was handed.
    /// </para>
    /// <para>
    /// One-shots (<see cref="PlayOneShot"/>) are mixed into the output after the ring copy, also
    /// while the ring is empty. They are never counted as played, belong to no epoch and are not
    /// touched by flushes; a new one replaces the sounding one, which fades out. The producer hands
    /// a one-shot over through a single pending slot that <see cref="Read"/> swaps out.
    /// </para>
    /// <para>
    /// Threading: <see cref="WritableFrames"/>, <see cref="Write"/>, <see cref="Commit"/>,
    /// <see cref="Flush"/> and <see cref="PlayOneShot"/> are called on the synthesis thread only,
    /// <see cref="Read"/> on the audio thread only, <see cref="TryTakeReport"/> on the synthesis
    /// thread only. The frame counters are published with <see cref="Volatile"/>; flushes travel as
    /// an ordered linked list of immutable requests allocated by the producer; reports travel in a
    /// fixed ring. <see cref="Read"/> never blocks and never allocates.
    /// </para>
    /// <para>
    /// An audio device (<see cref="AlphaTab.Platform.CSharp.ISynthAudioDevice"/>) uses <see cref="Read"/>,
    /// <see cref="OutputLatencyFrames"/> and <see cref="CapacityFrames"/>; the ring is created and fed
    /// by the synthesis thread host.
    /// </para>
    /// </remarks>
    public sealed class SpscAudioSink : ISynthAudioSink
    {
        /// <summary>Report slots between the audio thread and the synthesis thread.</summary>
        internal const int ReportCapacity = 256;

        /// <summary>
        /// Reads whose reports can be held back for <see cref="OutputLatencyFrames"/>; beyond it the
        /// oldest is reported early.
        /// </summary>
        internal const int LatencyHistoryCapacity = 256;

        private sealed class FlushRequest
        {
            public readonly int Epoch;
            public readonly long Marker;
            public readonly int FadeFrames;
            public FlushRequest? Next;

            public FlushRequest(int epoch, long marker, int fadeFrames)
            {
                Epoch = epoch;
                Marker = marker;
                FadeFrames = fadeFrames;
            }
        }

        private sealed class OneShot
        {
            public readonly float[] Data;
            public readonly int Offset;
            public readonly int Frames;
            public readonly int FadeFrames;

            public OneShot(float[] data, int offset, int frames, int fadeFrames)
            {
                Data = data;
                Offset = offset;
                Frames = frames;
                FadeFrames = fadeFrames;
            }
        }

        private readonly float[] _ring;
        private readonly int _capacityFrames;

        // One-shot slot, producer -> audio thread, and the consumer's one-shot state.
        private OneShot? _pendingOneShot;
        private OneShot? _oneShot;
        private int _oneShotPos;
        private OneShot? _oneShotFadeOut;
        private int _fadeOutPos;
        private int _fadeOutRemaining;
        private int _fadeOutTotal;

        // Producer state. _written is the absolute frame count written; published with Volatile.Write.
        private long _written;
        private int _producerEpoch;
        private FlushRequest _flushTail;

        // Consumer state. _read is the absolute frame count consumed or dropped; published with Volatile.Write.
        private long _read;
        private FlushRequest _flushSeen;
        private int _epoch;
        private long _played;
        private readonly float[] _fadeBuffer;
        private bool _fading;
        private int _fadeLength;
        private int _fadePos;
        private int _fadeRemaining;
        private double _fadeTotal;
        private int _fadeEpoch;
        private long _fadePlayed;
        private int _lastReportEpoch = -1;
        private long _lastReportPlayed = -1;

        // Device clock (frames pulled by Read, silence included) and the reports held back for the
        // device latency: the played count of the current epoch after each Read.
        private long _deviceFrames;
        private int _outputLatencyFrames;
        private readonly long[] _historyDeviceFrames = new long[LatencyHistoryCapacity];
        private readonly long[] _historyPlayed = new long[LatencyHistoryCapacity];
        private long _historyHead;
        private long _historyTail;

        // Reports, audio thread -> synthesis thread.
        private readonly int[] _reportEpochs = new int[ReportCapacity];
        private readonly long[] _reportPlayed = new long[ReportCapacity];
        private long _reportHead;
        private long _reportTail;

        private long _underrunFrames;
        private long _framesPlayedTotal;
        private long _droppedReports;
        private long _overflowFrames;

        /// <summary>
        /// Creates a ring holding <paramref name="bufferTimeMilliseconds"/> of audio at
        /// <paramref name="sampleRate"/>, rounded up to whole 128-frame render blocks.
        /// </summary>
        internal SpscAudioSink(double sampleRate, double bufferTimeMilliseconds)
        {
            var frames = (int)Math.Ceiling(sampleRate * bufferTimeMilliseconds / 1000.0);
            _capacityFrames = Math.Max(1, (frames + 127) / 128) * 128;
            _ring = new float[_capacityFrames * 2];
            _fadeBuffer = new float[_capacityFrames * 2];
            _flushTail = new FlushRequest(0, 0, 0);
            _flushSeen = _flushTail;
        }

        /// <summary>
        /// Called on the audio thread at the end of every <see cref="Read"/> that consumed audio or
        /// completed a flush: new space and reports are available. Must not block.
        /// </summary>
        internal Action? DataConsumed { get; set; }

        /// <summary>Ring size in stereo frames (the target buffer fill).</summary>
        public int CapacityFrames => _capacityFrames;

        /// <summary>
        /// Frames the device plays after <see cref="Read"/> handed them over (its buffer and output
        /// pipeline); reports of the playing epoch lag by this many pulled frames. Set by the device
        /// from any thread; 0 (the default) reports at once.
        /// </summary>
        public int OutputLatencyFrames
        {
            get => Volatile.Read(ref _outputLatencyFrames);
            set => Volatile.Write(ref _outputLatencyFrames, Math.Max(0, value));
        }

        /// <summary>Consumer epoch (the last flush the audio thread applied).</summary>
        internal int ConsumerEpoch => Volatile.Read(ref _epoch);

        /// <summary>Silent frames output inside an epoch after it had started playing.</summary>
        internal long UnderrunFrames => Interlocked.Read(ref _underrunFrames);

        /// <summary>Frames of audio output, all epochs, including fades.</summary>
        internal long FramesPlayedTotal => Interlocked.Read(ref _framesPlayedTotal);

        /// <summary>Reports dropped because the synthesis thread did not drain them in time.</summary>
        internal long DroppedReports => Interlocked.Read(ref _droppedReports);

        /// <summary>Frames passed to <see cref="Write"/> beyond <see cref="WritableFrames"/> and discarded.</summary>
        internal long OverflowFrames => Interlocked.Read(ref _overflowFrames);

        // ─── producer (synthesis thread) ─────────────────────────────────

        /// <inheritdoc cref="ISynthAudioSink.WritableFrames" />
        internal double WritableFrames => _capacityFrames - (_written - Volatile.Read(ref _read));

        /// <inheritdoc cref="ISynthAudioSink.Write" />
        internal void Write(Float32Array samples, double frames)
        {
            var count = (int)frames;
            var writable = (int)WritableFrames;
            if (count > writable)
            {
                Interlocked.Add(ref _overflowFrames, count - writable);
                count = writable;
            }

            if (count <= 0)
            {
                return;
            }

            var source = samples.Data;
            var pos = (int)(_written % _capacityFrames);
            var first = Math.Min(count, _capacityFrames - pos);
            Array.Copy(source.Array!, source.Offset, _ring, pos * 2, first * 2);
            if (count > first)
            {
                Array.Copy(source.Array!, source.Offset + first * 2, _ring, 0, (count - first) * 2);
            }

            Volatile.Write(ref _written, _written + count);
        }

        /// <summary>No-op: every written frame is visible to the consumer once <see cref="Write"/> returns.</summary>
        internal void Commit()
        {
        }

        /// <inheritdoc cref="ISynthAudioSink.Flush" />
        internal double Flush(double fadeFrames)
        {
            _producerEpoch++;
            var request = new FlushRequest(_producerEpoch, _written, Math.Max(0, (int)fadeFrames));
            Volatile.Write(ref _flushTail.Next, request);
            _flushTail = request;
            return _producerEpoch;
        }

        /// <summary>
        /// Takes the oldest pending consumer report (synthesis thread). Reports arrive in the order the
        /// consumer produced them; the final count of a faded epoch precedes the first report of the next.
        /// </summary>
        internal bool TryTakeReport(out int epoch, out long played)
        {
            var head = _reportHead;
            if (head == Volatile.Read(ref _reportTail))
            {
                epoch = 0;
                played = 0;
                return false;
            }

            var slot = (int)(head % ReportCapacity);
            epoch = _reportEpochs[slot];
            played = _reportPlayed[slot];
            Volatile.Write(ref _reportHead, head + 1);
            return true;
        }

        double ISynthAudioSink.WritableFrames => WritableFrames;

        void ISynthAudioSink.Write(Float32Array samples, double frames) => Write(samples, frames);

        void ISynthAudioSink.Commit() => Commit();

        double ISynthAudioSink.Flush(double fadeFrames) => Flush(fadeFrames);

        /// <inheritdoc cref="ISynthAudioSink.PlayOneShot" />
        internal void PlayOneShot(Float32Array samples, double frames, double fadeFrames)
        {
            var data = samples.Data;
            var oneShot = new OneShot(data.Array!, data.Offset, (int)frames, Math.Max(0, (int)fadeFrames));
            Interlocked.Exchange(ref _pendingOneShot, oneShot);
        }

        void ISynthAudioSink.PlayOneShot(Float32Array samples, double frames, double fadeFrames) =>
            PlayOneShot(samples, frames, fadeFrames);

        // ─── consumer (audio thread) ─────────────────────────────────────

        /// <summary>
        /// Fills <paramref name="frames"/> interleaved stereo frames of <paramref name="buffer"/> from
        /// <paramref name="offset"/> (in floats) with queued audio, silence where none is queued.
        /// Call from the audio callback only.
        /// </summary>
        public void Read(float[] buffer, int offset, int frames)
        {
            // _written is read before the flush list: frames beyond a flush marker are only
            // published after the flush request, so a request missed here also hides its data.
            var written = Volatile.Read(ref _written);
            var signal = false;
            FlushRequest? next;
            while ((next = Volatile.Read(ref _flushSeen.Next)) != null)
            {
                ApplyFlush(next);
                _flushSeen = next;
                signal = true;
            }

            var i = 0;
            var read = _read;
            while (i < frames)
            {
                if (_fading)
                {
                    i = RenderFade(buffer, offset, i, frames);
                    signal = true;
                    continue;
                }

                var available = written - read;
                if (available <= 0)
                {
                    Array.Clear(buffer, offset + i * 2, (frames - i) * 2);
                    if (_played > 0)
                    {
                        Interlocked.Add(ref _underrunFrames, frames - i);
                    }

                    break;
                }

                var n = (int)Math.Min(frames - i, available);
                var pos = (int)(read % _capacityFrames);
                var first = Math.Min(n, _capacityFrames - pos);
                Array.Copy(_ring, pos * 2, buffer, offset + i * 2, first * 2);
                if (n > first)
                {
                    Array.Copy(_ring, 0, buffer, offset + (i + first) * 2, (n - first) * 2);
                }

                read += n;
                i += n;
                _played += n;
                Interlocked.Add(ref _framesPlayedTotal, n);
                signal = true;
            }

            Volatile.Write(ref _read, read);
            MixOneShot(buffer, offset, frames);
            _deviceFrames += frames;
            var latency = Volatile.Read(ref _outputLatencyFrames);
            if (_fading)
            {
                PushReport(_fadeEpoch, _fadePlayed, false);
            }
            else if (latency == 0 && _historyHead == _historyTail)
            {
                PushReport(_epoch, _played, false);
            }
            else if (ReportAudible(latency))
            {
                signal = true;
            }

            if (signal)
            {
                DataConsumed?.Invoke();
            }
        }

        private void MixOneShot(float[] buffer, int offset, int frames)
        {
            var pending = Interlocked.Exchange(ref _pendingOneShot, null);
            if (pending != null)
            {
                var current = _oneShot;
                var left = current != null ? current.Frames - _oneShotPos : 0;
                if (current != null && left > 0 && pending.FadeFrames > 0)
                {
                    _oneShotFadeOut = current;
                    _fadeOutPos = _oneShotPos;
                    _fadeOutRemaining = Math.Min(left, pending.FadeFrames);
                    _fadeOutTotal = pending.FadeFrames;
                }
                else
                {
                    _oneShotFadeOut = null;
                }

                _oneShot = pending.Frames > 0 ? pending : null;
                _oneShotPos = 0;
            }

            var fading = _oneShotFadeOut;
            if (fading != null)
            {
                var n = Math.Min(frames, _fadeOutRemaining);
                var src = fading.Offset + _fadeOutPos * 2;
                var dst = offset;
                var remaining = _fadeOutRemaining;
                for (var k = 0; k < n; k++)
                {
                    remaining--;
                    var gain = (float)remaining / _fadeOutTotal;
                    buffer[dst++] += fading.Data[src++] * gain;
                    buffer[dst++] += fading.Data[src++] * gain;
                }

                _fadeOutPos += n;
                _fadeOutRemaining = remaining;
                if (remaining <= 0)
                {
                    _oneShotFadeOut = null;
                }
            }

            var oneShot = _oneShot;
            if (oneShot != null)
            {
                var n = Math.Min(frames, oneShot.Frames - _oneShotPos);
                var src = oneShot.Offset + _oneShotPos * 2;
                var dst = offset;
                for (var k = 0; k < n * 2; k++)
                {
                    buffer[dst++] += oneShot.Data[src++];
                }

                _oneShotPos += n;
                if (_oneShotPos >= oneShot.Frames)
                {
                    _oneShot = null;
                }
            }
        }

        private void ApplyFlush(FlushRequest request)
        {
            var read = _read;
            if (!_fading)
            {
                _fadeEpoch = _epoch;
                _fadePlayed = _played;
                var fade = (int)Math.Max(0, Math.Min(request.Marker - read, request.FadeFrames));
                for (var f = 0; f < fade; f++)
                {
                    var pos = (int)((read + f) % _capacityFrames) * 2;
                    _fadeBuffer[f * 2] = _ring[pos];
                    _fadeBuffer[f * 2 + 1] = _ring[pos + 1];
                }

                _fadeLength = fade;
                _fadePos = 0;
                if (fade > 0)
                {
                    _fading = true;
                    _fadeRemaining = fade;
                    _fadeTotal = fade;
                }
            }
            else if (request.FadeFrames < _fadeRemaining)
            {
                // A flush during a fade keeps fading the older audio, at most FadeFrames longer.
                var gain = _fadeRemaining / _fadeTotal;
                _fadeRemaining = request.FadeFrames;
                _fadeTotal = gain > 0 ? request.FadeFrames / gain : 1;
            }

            if (request.Marker > read)
            {
                Volatile.Write(ref _read, request.Marker);
            }

            Volatile.Write(ref _epoch, request.Epoch);
            _played = 0;
            _historyHead = _historyTail;
            if (!_fading)
            {
                PostFlushed();
            }
        }

        private int RenderFade(float[] buffer, int offset, int start, int frames)
        {
            if (_fadeRemaining <= 0 || _fadePos >= _fadeLength)
            {
                EndFade();
                return start;
            }

            var n = Math.Min(frames - start, Math.Min(_fadeLength - _fadePos, _fadeRemaining));
            var remaining = _fadeRemaining;
            var src = _fadePos * 2;
            var dst = offset + start * 2;
            for (var k = 0; k < n; k++)
            {
                remaining--;
                var gain = (float)(remaining / _fadeTotal);
                buffer[dst++] = _fadeBuffer[src++] * gain;
                buffer[dst++] = _fadeBuffer[src++] * gain;
            }

            _fadePos += n;
            _fadeRemaining = remaining;
            _fadePlayed += n;
            Interlocked.Add(ref _framesPlayedTotal, n);
            if (_fadeRemaining <= 0 || _fadePos >= _fadeLength)
            {
                EndFade();
            }

            return start + n;
        }

        private void EndFade()
        {
            _fading = false;
            _fadeRemaining = 0;
            PostFlushed();
        }

        private void PostFlushed()
        {
            PushReport(_fadeEpoch, _fadePlayed, true);
            PushReport(_epoch, _played, true);
            _fadeEpoch = _epoch;
            _fadePlayed = _played;
        }

        /// <summary>
        /// Records the played count of this Read and reports the newest recorded count the device
        /// has played out (pulled at least <paramref name="latency"/> frames ago).
        /// </summary>
        /// <returns>Whether a report was pushed.</returns>
        private bool ReportAudible(int latency)
        {
            var audible = -1L;
            if (_historyTail - _historyHead == LatencyHistoryCapacity)
            {
                audible = _historyPlayed[(int)(_historyHead % LatencyHistoryCapacity)];
                _historyHead++;
            }

            var slot = (int)(_historyTail % LatencyHistoryCapacity);
            _historyDeviceFrames[slot] = _deviceFrames;
            _historyPlayed[slot] = _played;
            _historyTail++;

            while (_historyHead != _historyTail)
            {
                var head = (int)(_historyHead % LatencyHistoryCapacity);
                if (_historyDeviceFrames[head] + latency > _deviceFrames)
                {
                    break;
                }

                audible = _historyPlayed[head];
                _historyHead++;
            }

            if (audible < 0 || (_epoch == _lastReportEpoch && audible <= _lastReportPlayed))
            {
                return false;
            }

            return PushReport(_epoch, audible, false);
        }

        private bool PushReport(int epoch, long played, bool always)
        {
            if (!always && epoch == _lastReportEpoch && played == _lastReportPlayed)
            {
                return false;
            }

            var tail = _reportTail;
            if (tail - Volatile.Read(ref _reportHead) >= ReportCapacity)
            {
                Interlocked.Increment(ref _droppedReports);
                return false;
            }

            var slot = (int)(tail % ReportCapacity);
            _reportEpochs[slot] = epoch;
            _reportPlayed[slot] = played;
            Volatile.Write(ref _reportTail, tail + 1);
            _lastReportEpoch = epoch;
            _lastReportPlayed = played;
            return true;
        }
    }
}
