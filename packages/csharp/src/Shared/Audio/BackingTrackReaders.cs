using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Core.Audio.Ogg;
using AlphaTab.Core.EcmaScript;
using NAudio.Wave;

namespace AlphaTab.AlphaSynth.Platform.Windows
{
    /// <summary>
    /// Opens the audio files of backing tracks as NAudio wave streams. Ogg Vorbis, the format of Guitar
    /// Pro 8, is decoded by the Vorbis decoder of alphaTab on the thread pool and held in memory as
    /// 16-bit PCM; every other format is opened by the reader of the host.
    /// </summary>
    /// <remarks>
    /// Linked as source into every package playing backing tracks through NAudio; it compiles against
    /// NAudio 2.x and 3.x. Created and called on the UI thread.
    /// </remarks>
    internal sealed class BackingTrackReaders
    {
        private readonly Func<Stream, WaveStream> _openOther;
        private readonly Action<Action> _postToUi;
        private int _generation;

        /// <param name="openOther">Opens a reader for a file in another format than Ogg Vorbis; throws
        /// when the format is not supported.</param>
        /// <param name="postToUi">Runs an action on the UI thread, asynchronously.</param>
        public BackingTrackReaders(Func<Stream, WaveStream> openOther, Action<Action> postToUi)
        {
            _openOther = openOther;
            _postToUi = postToUi;
        }

        /// <summary>
        /// Opens <paramref name="file"/> and passes its reader to <paramref name="opened"/>, or the reason
        /// it cannot be read to <paramref name="failed"/>, on the UI thread. Files in other formats than
        /// Ogg Vorbis are opened before this method returns. Only the latest call that was not cancelled
        /// reports; readers decoded for earlier ones are disposed.
        /// </summary>
        public void Open(Uint8Array file, Action<WaveStream> opened, Action<Exception> failed)
        {
            var generation = ++_generation;
            var data = file.Buffer.Raw;
            var offset = (int)file.ByteOffset;
            var length = (int)file.Length;
            if (!IsOgg(data, offset, length))
            {
                WaveStream reader;
                try
                {
                    reader = _openOther(new MemoryStream(data, offset, length, false));
                }
                catch (Exception e)
                {
                    failed(e);
                    return;
                }

                opened(reader);
                return;
            }

            Task.Run(() =>
            {
                WaveStream? reader = null;
                Exception? error = null;
                try
                {
                    reader = DecodeOggVorbis(file);
                }
                catch (Exception e)
                {
                    error = e;
                }

                _postToUi(() =>
                {
                    if (generation != _generation)
                    {
                        reader?.Dispose();
                    }
                    else if (reader != null)
                    {
                        opened(reader);
                    }
                    else
                    {
                        failed(error!);
                    }
                });
            });
        }

        /// <summary>Drops the result of a pending <see cref="Open"/>.</summary>
        public void Cancel()
        {
            _generation++;
        }

        private static bool IsOgg(byte[] data, int offset, int length)
        {
            return length >= 4 && data[offset] == 'O' && data[offset + 1] == 'g' && data[offset + 2] == 'g' &&
                   data[offset + 3] == 'S';
        }

        private static WaveStream DecodeOggVorbis(Uint8Array data)
        {
            var job = new VorbisDecodeJob(data, true);
            while (!job.IsDone)
            {
                job.Step(int.MaxValue);
            }

            return new PcmWaveStream(job.Result!.Data, new WaveFormat((int)job.SampleRate, 16, (int)job.Channels));
        }

        /// <summary>Interleaved 16-bit PCM held in memory; positions are aligned to whole frames.</summary>
        private sealed class PcmWaveStream : WaveStream
        {
            private readonly ArraySegment<short> _samples;
            private long _position;

            public PcmWaveStream(ArraySegment<short> samples, WaveFormat format)
            {
                _samples = samples;
                WaveFormat = format;
            }

            public override WaveFormat WaveFormat { get; }

            public override long Length => _samples.Count * 2L;

            public override long Position
            {
                get => _position;
                set => _position = System.Math.Max(0, System.Math.Min(Length, value - value % WaveFormat.BlockAlign));
            }

            public override int Read(byte[] buffer, int offset, int count)
            {
                return Read(buffer.AsSpan(offset, count));
            }

            public override int Read(Span<byte> buffer)
            {
                // PCM is little-endian, the byte order of every platform alphaTab runs on
                var bytes = MemoryMarshal.AsBytes(_samples.AsSpan()).Slice((int)_position);
                var count = System.Math.Min(buffer.Length, bytes.Length);
                bytes.Slice(0, count).CopyTo(buffer);
                _position += count;
                return count;
            }
        }
    }
}
