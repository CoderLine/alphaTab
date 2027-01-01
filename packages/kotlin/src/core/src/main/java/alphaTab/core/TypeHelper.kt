@file:OptIn(ExperimentalContracts::class)

package alphaTab.core

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.async
import kotlin.contracts.ExperimentalContracts
import kotlin.contracts.contract

typealias Disposable = AutoCloseable

internal class TypeHelper {
    companion object {
        public fun isTruthy(s: String?): Boolean {
            contract { returns(true) implies (s != null) }
            return s != null && s.isNotEmpty()
        }

        public fun isTruthy(b: Boolean?): Boolean {
            return b != null && b
        }

        public fun isTruthy(s: Any?): Boolean {
            contract { returns(true) implies (s != null) }
            return s != null
        }

        public fun isTruthy(s: Double): Boolean {
            return !s.isNaN() && s != 0.0
        }

        public fun typeOf(s: Any?): String {
            return when (s) {
                is String -> "string"
                is Boolean -> "boolean"
                is Byte,
                is Short,
                is Int,
                is Long,
                is UByte,
                is UShort,
                is UInt,
                is ULong,
                is Float,
                is Double,
                is IAlphaTabEnum -> "number"

                null -> "undefined"
                is Function<*> -> "function"
                else -> "object"
            }
        }

        public fun <T> suspendToDeferred(block: suspend CoroutineScope.() -> T): kotlinx.coroutines.Deferred<T> {
            @Suppress("OPT_IN_USAGE")
            return GlobalScope.async {
                block()
            }
        }

        /**
         * `new Promise(executor)`: the executor runs synchronously, and an exception it throws
         * rejects the returned deferred.
         */
        public fun <T> createPromise(action: (resolve: (T) -> Unit, reject: (Any) -> Unit) -> Unit): kotlinx.coroutines.Deferred<T> {
            val d = CompletableDeferred<T>()
            val reject: (Any) -> Unit = {
                d.completeExceptionally(it as? Throwable ?: Error("Promise rejected with: $it"))
            }
            try {
                action({ d.complete(it) }, reject)
            } catch (e: Throwable) {
                d.completeExceptionally(e)
            }
            return d
        }

        fun unknownToNumber(v: Any?): Double = when (v) {
            is Number -> v.toDouble()
            is IAlphaTabEnum -> v.toDouble()
            is UByte -> v.toDouble()
            is UShort -> v.toDouble()
            is UInt -> v.toDouble()
            is ULong -> v.toDouble()
            null -> throw ClassCastException("Cannot cast null to number")
            else -> throw ClassCastException("Cannot cast ${v.javaClass.name} to number")
        }
    }
}
