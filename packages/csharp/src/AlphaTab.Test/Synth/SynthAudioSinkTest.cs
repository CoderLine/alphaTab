using System;
using Math = System.Math;
using System.Collections.Generic;
using System.Threading;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.AlphaSynth.Player;
using AlphaTab.Core.EcmaScript;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using TestClassAttribute = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethodAttribute = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;

namespace AlphaTab.Synth
{
    [TestClass]
    public class SynthAudioSinkTest
    {
        private static List<long[]> TakeReports(SynthAudioSink sink)
        {
            var reports = new List<long[]>();
            while (sink.TryTakeReport(out var epoch, out var played))
            {
                reports.Add(new long[] { epoch, played });
            }

            return reports;
        }

        private static List<long> ReadAndReport(SynthAudioSink sink, float[] output, int reads, int frames)
        {
            var played = new List<long>();
            for (var r = 0; r < reads; r++)
            {
                sink.Read(output, 0, frames);
                foreach (var report in TakeReports(sink))
                {
                    played.Add(report[1]);
                }
            }

            return played;
        }

        [TestMethod]
        public void OneShotMixesOnTopWithoutChangingPlayedCountsOrReports()
        {
            var a = new SynthAudioSink(44100, 100);
            var b = new SynthAudioSink(44100, 100);
            a.Write(SinkTestData.Constant(500, 0.5f), 500);
            b.Write(SinkTestData.Constant(500, 0.5f), 500);
            ((ISynthAudioSink)b).PlayOneShot(SinkTestData.Constant(300, 0.25f), 300, 64);
            var outA = new float[512 * 2];
            var outB = new float[512 * 2];
            for (var r = 0; r < 4; r++)
            {
                a.Read(outA, r * 256, 128);
                b.Read(outB, r * 256, 128);
            }

            for (var k = 0; k < 512; k++)
            {
                var expected = outA[k * 2] + (k < 300 ? 0.25f : 0f);
                Assert.AreEqual(expected, outB[k * 2], 1e-6, $"frame {k}");
                Assert.AreEqual(outA[k * 2 + 1] + (k < 300 ? 0.25f : 0f), outB[k * 2 + 1], 1e-6);
            }

            var reportsA = TakeReports(a);
            var reportsB = TakeReports(b);
            Assert.AreEqual(reportsA.Count, reportsB.Count);
            for (var i = 0; i < reportsA.Count; i++)
            {
                CollectionAssert.AreEqual(reportsA[i], reportsB[i]);
            }

            Assert.AreEqual(a.FramesPlayedTotal, b.FramesPlayedTotal);
        }

        [TestMethod]
        public void OneShotSoundsWhileTheRingIsEmptyAndThroughAFlush()
        {
            var sink = new SynthAudioSink(44100, 100);
            ((ISynthAudioSink)sink).PlayOneShot(SinkTestData.Constant(1000, 0.5f), 1000, 64);
            var output = new float[128 * 2];
            sink.Read(output, 0, 128);
            Assert.AreEqual(0.5f, output[0]);
            Assert.AreEqual(0.5f, output[255]);
            sink.Flush(128);
            sink.Read(output, 0, 128);
            Assert.AreEqual(0.5f, output[255]);
            Assert.AreEqual(0, sink.FramesPlayedTotal);
            foreach (var report in TakeReports(sink))
            {
                Assert.AreEqual(0, report[1]);
            }
        }

        [TestMethod]
        public void NewOneShotFadesOutTheSoundingOne()
        {
            var sink = new SynthAudioSink(44100, 100);
            var oneShots = (ISynthAudioSink)sink;
            oneShots.PlayOneShot(SinkTestData.Constant(1000, 1f), 1000, 64);
            var output = new float[256 * 2];
            sink.Read(output, 0, 128);
            oneShots.PlayOneShot(SinkTestData.Constant(1000, 0.25f), 1000, 100);
            sink.Read(output, 0, 256);
            foreach (var k in new[] { 0, 49, 99 })
            {
                Assert.AreEqual(0.25 + (100 - 1 - k) / 100.0, output[k * 2], 1e-6, $"frame {k}");
            }

            Assert.AreEqual(0.25f, output[100 * 2]);
            Assert.AreEqual(0.25f, output[255 * 2]);
        }

        [TestMethod]
        public void OutputLatencyHoldsReportsBackUntilTheDevicePlayedTheFrames()
        {
            var sink = new SynthAudioSink(44100, 100);
            sink.OutputLatencyFrames = 256;
            sink.Write(SinkTestData.Constant(1000, 1f), 1000);
            var output = new float[256];
            // a frame is audible once the device pulled 256 further frames: 128-frame reads report
            // the count of two reads earlier
            CollectionAssert.AreEqual(new List<long>(), ReadAndReport(sink, output, 2, 128));
            CollectionAssert.AreEqual(new List<long> { 128, 256, 384 }, ReadAndReport(sink, output, 3, 128));
            Assert.AreEqual(640, sink.FramesPlayedTotal);
        }

        [TestMethod]
        public void OutputLatencyReportsCatchUpWhileTheDevicePullsSilence()
        {
            var sink = new SynthAudioSink(44100, 100);
            sink.OutputLatencyFrames = 256;
            var signals = 0;
            sink.DataConsumed = () => signals++;
            sink.Write(SinkTestData.Constant(300, 1f), 300);
            var output = new float[256];
            CollectionAssert.AreEqual(new List<long> { 128, 256 }, ReadAndReport(sink, output, 4, 128));
            // the ring is empty: the last frames are reported when the silence after them was pulled
            var before = signals;
            CollectionAssert.AreEqual(new List<long> { 300 }, ReadAndReport(sink, output, 1, 128));
            Assert.AreEqual(before + 1, signals, "the delayed report wakes the synthesis thread");
            CollectionAssert.AreEqual(new List<long>(), ReadAndReport(sink, output, 3, 128));
            Assert.AreEqual(8 * 128 - 300, sink.UnderrunFrames);
        }

        [TestMethod]
        public void OutputLatencyDoesNotDelayTheReportsOfAFlush()
        {
            var sink = new SynthAudioSink(44100, 100);
            sink.OutputLatencyFrames = 256;
            sink.Write(SinkTestData.Constant(1000, 1f), 1000);
            var output = new float[256];
            CollectionAssert.AreEqual(new List<long> { 128, 256 }, ReadAndReport(sink, output, 4, 128));

            // pause: the faded epoch reports every frame handed to the device, at once
            sink.Flush(64);
            sink.Read(output, 0, 128);
            var reports = TakeReports(sink);
            Assert.AreEqual(2, reports.Count);
            CollectionAssert.AreEqual(new long[] { 0, 576 }, reports[0]);
            CollectionAssert.AreEqual(new long[] { 1, 0 }, reports[1]);

            // the new epoch is held back again
            sink.Write(SinkTestData.Constant(500, 0.5f), 500);
            CollectionAssert.AreEqual(new List<long> { 128 }, ReadAndReport(sink, output, 3, 128));
        }

        [TestMethod]
        public void OutputLatencyNeverMovesTheReportBackwards()
        {
            var sink = new SynthAudioSink(44100, 100);
            sink.Write(SinkTestData.Constant(1000, 1f), 1000);
            var output = new float[256];
            CollectionAssert.AreEqual(new List<long> { 128, 256, 384, 512 }, ReadAndReport(sink, output, 4, 128));

            // a device reporting a latency only now: no report until the frames after 512 are audible
            sink.OutputLatencyFrames = 384;
            CollectionAssert.AreEqual(new List<long>(), ReadAndReport(sink, output, 3, 128));
            CollectionAssert.AreEqual(new List<long> { 640, 768 }, ReadAndReport(sink, output, 2, 128));

            // a shrinking latency reports the newer counts at once
            sink.OutputLatencyFrames = 0;
            CollectionAssert.AreEqual(new List<long> { 1000 }, ReadAndReport(sink, output, 1, 128));
        }

        [TestMethod]
        public void OutputLatencyIsNeverNegative()
        {
            var sink = new SynthAudioSink(44100, 100);
            sink.OutputLatencyFrames = -5;
            Assert.AreEqual(0, sink.OutputLatencyFrames);
        }

        [TestMethod]
        public void CapacityIsRoundedUpToRenderBlocks()
        {
            var sink = new SynthAudioSink(44100, 100);
            Assert.AreEqual(4480, sink.CapacityFrames);
            Assert.AreEqual(4480.0, sink.WritableFrames);
            sink.Write(SinkTestData.Constant(1000, 1f), 1000);
            Assert.AreEqual(3480.0, sink.WritableFrames);
        }

        [TestMethod]
        public void FlushFadesTheHeardAudioThenPlaysTheNewEpoch()
        {
            var sink = new SynthAudioSink(44100, 100);
            sink.Write(SinkTestData.Constant(1000, 1f), 1000);
            var output = new float[400];
            sink.Read(output, 0, 100);
            Assert.AreEqual(1f, output[198]);

            Assert.AreEqual(1.0, sink.Flush(64));
            sink.Write(SinkTestData.Constant(500, 0.5f), 500);
            sink.Read(output, 0, 200);
            for (var k = 0; k < 64; k++)
            {
                Assert.AreEqual((63 - k) / 64.0, output[k * 2], 1e-6, $"fade frame {k}");
                Assert.AreEqual((63 - k) / 64.0, output[k * 2 + 1], 1e-6, $"fade frame {k}");
            }

            for (var k = 64; k < 200; k++)
            {
                Assert.AreEqual(0.5f, output[k * 2], $"new epoch frame {k}");
            }

            var reports = TakeReports(sink);
            Assert.AreEqual(4, reports.Count);
            CollectionAssert.AreEqual(new long[] { 0, 100 }, reports[0]);
            CollectionAssert.AreEqual(new long[] { 0, 164 }, reports[1]);
            CollectionAssert.AreEqual(new long[] { 1, 0 }, reports[2]);
            CollectionAssert.AreEqual(new long[] { 1, 136 }, reports[3]);
            // 836 old-epoch frames were dropped, 364 new-epoch frames remain queued.
            Assert.AreEqual(4480.0 - 364, sink.WritableFrames);
            Assert.AreEqual(0, sink.UnderrunFrames);
        }

        [TestMethod]
        public void FlushDuringFadeShortensTheFadeFromItsCurrentGain()
        {
            var sink = new SynthAudioSink(44100, 100);
            sink.Write(SinkTestData.Constant(1000, 1f), 1000);
            var output = new float[200];
            sink.Read(output, 0, 10);
            sink.Flush(100);
            sink.Read(output, 0, 50);
            Assert.AreEqual(99 / 100.0, output[0], 1e-6);
            Assert.AreEqual(50 / 100.0, output[49 * 2], 1e-6);

            Assert.AreEqual(2.0, sink.Flush(10));
            sink.Write(SinkTestData.Constant(100, 0.25f), 100);
            sink.Read(output, 0, 30);
            // gain 0.5 continues over 10 frames: total = 10 / 0.5 = 20.
            for (var k = 0; k < 10; k++)
            {
                Assert.AreEqual((9 - k) / 20.0, output[k * 2], 1e-6, $"shortened fade frame {k}");
            }

            for (var k = 10; k < 30; k++)
            {
                Assert.AreEqual(0.25f, output[k * 2], $"epoch 2 frame {k}");
            }

            var reports = TakeReports(sink);
            var last = reports.Count - 1;
            CollectionAssert.AreEqual(new long[] { 0, 70 }, reports[last - 2]);
            CollectionAssert.AreEqual(new long[] { 2, 0 }, reports[last - 1]);
            CollectionAssert.AreEqual(new long[] { 2, 20 }, reports[last]);
            Assert.IsFalse(reports.Exists(r => r[0] == 1), "skipped epoch 1 is never reported");
        }

        [TestMethod]
        public void FlushWithNothingQueuedCompletesAtOnce()
        {
            var sink = new SynthAudioSink(48000, 50);
            var output = new float[40];
            output[0] = 7;
            sink.Flush(144);
            sink.Read(output, 0, 20);
            Assert.AreEqual(0f, output[0]);
            var reports = TakeReports(sink);
            Assert.AreEqual(2, reports.Count);
            CollectionAssert.AreEqual(new long[] { 0, 0 }, reports[0]);
            CollectionAssert.AreEqual(new long[] { 1, 0 }, reports[1]);
            Assert.AreEqual(0, sink.UnderrunFrames, "silence before an epoch starts is no underrun");
        }

        [TestMethod]
        public void UnderrunOutputsSilenceWithoutAdvancingThePosition()
        {
            var sink = new SynthAudioSink(44100, 50);
            sink.Write(SinkTestData.Constant(100, 1f), 100);
            var output = new float[600];
            sink.Read(output, 0, 300);
            Assert.AreEqual(1f, output[99 * 2]);
            Assert.AreEqual(0f, output[100 * 2]);
            Assert.AreEqual(200, sink.UnderrunFrames);
            var reports = TakeReports(sink);
            CollectionAssert.AreEqual(new long[] { 0, 100 }, reports[reports.Count - 1]);
        }

        [TestMethod]
        public void WriteBeyondWritableFramesIsDiscarded()
        {
            var sink = new SynthAudioSink(44100, 1);
            Assert.AreEqual(128, sink.CapacityFrames);
            sink.Write(SinkTestData.Constant(200, 1f), 200);
            Assert.AreEqual(72, sink.OverflowFrames);
            Assert.AreEqual(0.0, sink.WritableFrames);
        }

        [TestMethod]
        [Timeout(60000)]
        public void ProducerAndConsumerThreadsTransferEveryFrameOnce()
        {
            const int total = 2_000_000;
            var sink = new SynthAudioSink(44100, 50);
            var space = new AutoResetEvent(false);
            sink.DataConsumed = () => space.Set();
            var error = (Exception?)null;
            var stop = 0;
            long lastPlayed = -1;
            var reportsMonotonic = true;
            void DrainReports()
            {
                while (sink.TryTakeReport(out var epoch, out var played))
                {
                    reportsMonotonic &= epoch == 0 && played >= lastPlayed;
                    lastPlayed = played;
                }
            }

            var producer = new Thread(() =>
            {
                var block = new float[256];
                var samples = new Float32Array(block);
                var next = 1;
                while (next <= total && Volatile.Read(ref stop) == 0)
                {
                    DrainReports();
                    if (sink.WritableFrames < 128)
                    {
                        space.WaitOne(5);
                        continue;
                    }

                    var frames = Math.Min(128, total - next + 1);
                    for (var f = 0; f < frames; f++)
                    {
                        block[f * 2] = next + f;
                        block[f * 2 + 1] = -(next + f);
                    }

                    sink.Write(samples, frames);
                    next += frames;
                }
            });

            long expected = 1;
            var consumer = new Thread(() =>
            {
                var random = new Random(4711);
                var buffer = new float[2048];
                try
                {
                    while (expected <= total)
                    {
                        var frames = random.Next(1, 1024);
                        sink.Read(buffer, 0, frames);
                        for (var f = 0; f < frames; f++)
                        {
                            var l = buffer[f * 2];
                            if (l == 0)
                            {
                                continue;
                            }

                            if (l != expected || buffer[f * 2 + 1] != -expected)
                            {
                                throw new InvalidOperationException($"frame {l}/{buffer[f * 2 + 1]}, expected {expected}");
                            }

                            expected++;
                        }

                        if (random.Next(64) == 0)
                        {
                            Thread.Sleep(1);
                        }
                    }
                }
                catch (Exception e)
                {
                    error = e;
                    expected = long.MaxValue;
                }
            });

            producer.Start();
            consumer.Start();
            consumer.Join();
            Volatile.Write(ref stop, 1);
            producer.Join();
            Assert.IsNull(error, error?.Message);
            Assert.AreEqual(total + 1, expected);
            Assert.AreEqual(total, sink.FramesPlayedTotal);
            DrainReports();
            Assert.IsTrue(reportsMonotonic, "reports are cumulative and of epoch 0");
            Assert.AreEqual(total, lastPlayed);
        }

        [TestMethod]
        [Timeout(60000)]
        public void FlushesUnderThreadsNeverLeakFramesOfAnEarlierEpoch()
        {
            const int flushes = 300;
            const int finalFrames = 20000;
            var sink = new SynthAudioSink(44100, 20);
            var space = new AutoResetEvent(false);
            sink.DataConsumed = () => space.Set();
            var finalEpoch = -1;
            var consumerDone = 0;

            var producer = new Thread(() =>
            {
                var block = new float[256];
                var samples = new Float32Array(block);
                var random = new Random(17);
                var epoch = 0;
                var seq = 1;
                var untilFlush = random.Next(64, 4000);
                while (Volatile.Read(ref consumerDone) == 0)
                {
                    if (epoch == flushes && seq > finalFrames)
                    {
                        break;
                    }

                    if (epoch < flushes && untilFlush <= 0)
                    {
                        epoch = (int)sink.Flush(0);
                        seq = 1;
                        untilFlush = random.Next(64, 4000);
                        if (epoch == flushes)
                        {
                            Volatile.Write(ref finalEpoch, epoch);
                        }

                        continue;
                    }

                    if (sink.WritableFrames < 128)
                    {
                        space.WaitOne(5);
                        continue;
                    }

                    var frames = epoch == flushes ? Math.Min(128, finalFrames - seq + 1) : 128;
                    for (var f = 0; f < frames; f++)
                    {
                        block[f * 2] = seq + f;
                        block[f * 2 + 1] = epoch + 1;
                    }

                    sink.Write(samples, frames);
                    seq += frames;
                    untilFlush -= frames;
                }
            });

            var failures = new List<string>();
            var epochsSeen = 0;
            var consumer = new Thread(() =>
            {
                var buffer = new float[1024];
                var random = new Random(23);
                var currentEpoch = -1;
                long expected = 1;
                while (true)
                {
                    var frames = random.Next(32, 512);
                    sink.Read(buffer, 0, frames);
                    var epoch = sink.ConsumerEpoch;
                    for (var f = 0; f < frames; f++)
                    {
                        var seq = buffer[f * 2];
                        if (seq == 0)
                        {
                            continue;
                        }

                        var tag = (int)buffer[f * 2 + 1] - 1;
                        if (tag != epoch)
                        {
                            failures.Add($"frame of epoch {tag} played in epoch {epoch}");
                            return;
                        }

                        if (tag != currentEpoch)
                        {
                            currentEpoch = tag;
                            expected = 1;
                            epochsSeen++;
                        }

                        if (seq != expected)
                        {
                            failures.Add($"epoch {tag}: frame {seq}, expected {expected}");
                            return;
                        }

                        expected++;
                    }

                    if (currentEpoch == flushes && expected > finalFrames)
                    {
                        return;
                    }
                }
            });

            producer.Start();
            consumer.Start();
            consumer.Join();
            Volatile.Write(ref consumerDone, 1);
            producer.Join();
            Assert.AreEqual(0, failures.Count, string.Join("; ", failures));
            Assert.AreEqual(flushes, Volatile.Read(ref finalEpoch));
            Assert.IsTrue(epochsSeen > 1, $"epochs seen: {epochsSeen}");
        }
    }
}
