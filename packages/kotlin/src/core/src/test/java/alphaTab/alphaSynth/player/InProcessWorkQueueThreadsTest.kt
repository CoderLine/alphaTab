package alphaTab.alphaSynth.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread

class InProcessWorkQueueThreadsTest {
    /** Many messages, so both threads overlap in every round also on few cores. */
    @Test
    fun twoThreadsAddWork() {
        val failure = AtomicReference<Throwable?>(null)
        val running = AtomicInteger(0)
        val parallel = AtomicInteger(0)
        val barrier = CyclicBarrier(2)
        var queue = InProcessWorkQueue()
        // changed by the work only, which never runs in parallel
        val done = IntArray(2)
        val outOfOrder = AtomicInteger(0)

        fun add(thread: Int) {
            queue.start { }
            for (i in 0 until MESSAGES) {
                queue.enqueue {
                    if (running.incrementAndGet() != 1) {
                        parallel.incrementAndGet()
                    }
                    if (done[thread]++ != i) {
                        outOfOrder.incrementAndGet()
                    }
                    running.decrementAndGet()
                }
            }
        }

        val other = thread {
            for (round in 0 until ROUNDS) {
                barrier.await()
                try {
                    add(1)
                } catch (e: Throwable) {
                    failure.compareAndSet(null, e)
                }
                barrier.await()
            }
        }
        for (round in 0 until ROUNDS) {
            queue = InProcessWorkQueue()
            done.fill(0)
            barrier.await()
            try {
                add(0)
            } catch (e: Throwable) {
                failure.compareAndSet(null, e)
            }
            barrier.await()
            if (done[0] != MESSAGES || done[1] != MESSAGES) {
                failure.compareAndSet(null, AssertionError("round $round ran ${done[0]} and ${done[1]} messages"))
            }
        }
        other.join()

        assertNull(failure.get()?.toString(), failure.get())
        assertEquals("work ran in parallel", 0, parallel.get())
        assertEquals("work ran out of order", 0, outOfOrder.get())
    }

    private companion object {
        const val ROUNDS = 100
        const val MESSAGES = 10000
    }
}
