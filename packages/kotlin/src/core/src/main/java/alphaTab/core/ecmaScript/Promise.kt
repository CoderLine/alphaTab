package alphaTab.core.ecmaScript

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.selects.select

internal class Promise {
    companion object {
        fun <T> race(promises: alphaTab.collections.List<kotlinx.coroutines.Deferred<T>>): kotlinx.coroutines.Deferred<T> {
            @Suppress("OPT_IN_USAGE")
            return GlobalScope.async {
                coroutineScope {
                    select {
                        for (p in promises) {
                            p.onAwait { it }
                        }
                    }.also { coroutineContext.cancelChildren() }
                }
            }
        }

        fun <T> withResolvers(): PromiseWithResolvers<T> {
            return PromiseWithResolvers();
        }

        fun <T> reject(error: Throwable): Deferred<T> {
            val d = CompletableDeferred<T>()
            d.completeExceptionally(error)
            return d
        }

        fun <T> resolve(value: T): Deferred<T> {
            return CompletableDeferred(value)
        }

        fun resolve(): Deferred<Unit> {
            return CompletableDeferred(Unit)
        }
    }
}
