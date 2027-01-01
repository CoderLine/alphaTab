package alphaTab.core.ecmaScript

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Deferred

internal object Promise {
    fun <T> reject(error: Throwable): Deferred<T> =
        CompletableDeferred<T>().also { it.completeExceptionally(error) }
}
