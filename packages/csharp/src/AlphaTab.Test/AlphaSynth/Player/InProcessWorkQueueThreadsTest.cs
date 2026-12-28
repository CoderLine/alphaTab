using System;
using System.Threading;
using AlphaTab.AlphaSynth.Player;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using TestClassAttribute = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethodAttribute = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;

namespace AlphaTab.AlphaSynth.Player;

[TestClass]
public class InProcessWorkQueueThreadsTest
{
    private const int Rounds = 100;
    private const int Messages = 10000;

    /// <summary>
    /// Many messages, so both threads overlap in every round also on few cores.
    /// </summary>
    [TestMethod]
    public void TwoThreadsAddWork()
    {
        Exception? failure = null;
        var running = 0;
        var parallel = 0;
        var outOfOrder = 0;
        // changed by the work only, which never runs in parallel
        var done = new int[2];
        var queue = new InProcessWorkQueue();
        using var barrier = new Barrier(2);

        void Add(int thread)
        {
            try
            {
                queue.Start(() => { });
                for (var i = 0; i < Messages; i++)
                {
                    var index = i;
                    queue.Enqueue(() =>
                    {
                        if (Interlocked.Increment(ref running) != 1)
                        {
                            Interlocked.Increment(ref parallel);
                        }

                        if (done[thread]++ != index)
                        {
                            Interlocked.Increment(ref outOfOrder);
                        }

                        Interlocked.Decrement(ref running);
                    });
                }
            }
            catch (Exception e)
            {
                Interlocked.CompareExchange(ref failure, e, null);
            }
        }

        var other = new Thread(() =>
        {
            for (var round = 0; round < Rounds; round++)
            {
                barrier.SignalAndWait();
                Add(1);
                barrier.SignalAndWait();
            }
        });
        other.Start();
        for (var round = 0; round < Rounds; round++)
        {
            queue = new InProcessWorkQueue();
            System.Array.Clear(done);
            barrier.SignalAndWait();
            Add(0);
            barrier.SignalAndWait();
            if (done[0] != Messages || done[1] != Messages)
            {
                failure ??= new InvalidOperationException(
                    $"round {round} ran {done[0]} and {done[1]} messages");
            }
        }

        other.Join();
        Assert.IsNull(failure, failure?.ToString());
        Assert.AreEqual(0, parallel, "work ran in parallel");
        Assert.AreEqual(0, outOfOrder, "work ran out of order");
    }
}
