@file:Suppress("NOTHING_TO_INLINE")
@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core

import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import alphaTab.collections.List
import alphaTab.core.ecmaScript.RegExp

internal fun String.substr(start: Double, length: Double = Double.POSITIVE_INFINITY): String =
    Texts.substr(this, start, length)

internal fun String.substring(start: Double, end: Double = Double.POSITIVE_INFINITY): String =
    Texts.substring(this, start, end)

internal fun String.charAt(index: Double): String = Texts.charAt(this, index)

internal inline fun String.charCodeAt(index: Double): Double = Texts.charCodeAt(this, index)

internal inline operator fun String.get(index: Double): Char = this[index.toInt()]

internal fun String.indexOfInDouble(item: String, start: Double = 0.0): Double =
    Texts.indexOf(this, item, start).toDouble()

internal inline fun String.lastIndexOfInDouble(item: String): Double = this.lastIndexOf(item, this.length).toDouble()

internal fun String.splitBy(separator: String): List<String> = Texts.split(this, separator)

internal fun String.replaceAll(before: String, after: String): String = Texts.replaceAll(this, before, after)

internal fun String.repeat(count: Double): String = Texts.repeat(this, count)

internal fun String.padStart(length: Double, pad: String): String = Texts.padStart(this, length, pad)

// the next two take the place of functions of Kotlin with other rules
internal fun String.trim(): String = Texts.trim(this)

internal fun String.trimEnd(): String = Texts.trimEnd(this)

internal fun String.splitBy(pattern: RegExp): List<String> {
    return pattern.split(this)
}

internal fun String.replace(pattern: RegExp, replacement: String): String = pattern.replace(this) { _, _ -> replacement }

internal fun String.replace(pattern: RegExp, replacer: (match: String, group: String) -> String): String =
    pattern.replace(this, replacer)

internal fun Double.toInvariantString(radix: Double): String = Numbers.toRadix(this, radix)

internal fun Double.toInvariantString(): String = Numbers.toText(this)

internal inline fun Int.toInvariantString(): String = this.toString()

internal inline fun IAlphaTabEnum.toInvariantString(): String {
    return this.value.toString()
}

internal fun String.replaceAll(search: RegExp, replacer: (match: String) -> String): String =
    search.replace(this) { match, _ -> replacer(match) }

internal inline fun IAlphaTabEnum.toDouble(): Double {
    return this.value.toDouble()
}

internal inline fun IAlphaTabEnum?.toDouble(): Double? {
    return this?.value.toDouble()
}

internal inline fun IAlphaTabEnum.toInt(): Int {
    return this.value
}

internal inline fun IAlphaTabEnum?.toInt(): Int? {
    return this?.value
}

internal inline fun Double.toTemplate(): String {
    return this.toInvariantString()
}

internal inline fun Double?.toTemplate(): String {
    return this?.toInvariantString() ?: ""
}

internal fun Any?.toTemplate(): String = when (this) {
    null -> ""
    is IAlphaTabEnum -> this.toInvariantString()
    is Double -> this.toTemplate()
    else -> this.toString()
}

internal fun Any?.toDouble(): Double {
    if (this is Double) {
        return this
    }
    if (this == null) {
        throw ClassCastException("Cannot cast null to double")
    }
    throw ClassCastException("Cannot cast ${this::class.simpleName} to double")
}

internal inline fun Int?.toDouble(): Double? {
    return this?.toDouble()
}

internal class Globals {
    companion object {
        inline fun setImmediate(action: () -> Unit) {
            action()
        }

        inline fun setTimeout(noinline action: () -> Unit, millis: Double): Deferred<Unit> {
            @Suppress("OPT_IN_USAGE")
            return GlobalScope.async {
                delay(millis.toLong())
                action()
            }
        }

        val console = Console()

        const val Infinity: Double = Double.POSITIVE_INFINITY
        const val NaN: Double = Double.NaN

        val performance = Performance()
    }
}

internal class Performance {
    fun now(): Double {
        return System.currentTimeMillis().toDouble()
    }
}

internal fun List<Char>.toCharArray(): CharArray {
    val result = CharArray(length.toInt())
    var index = 0
    for (element in this) {
        result[index++] = element
    }
    return result
}

internal inline fun <reified T> List<T>.spread(): Array<T> {
    return Array(count) { getAt(it) }
}

internal fun <T> List<T?>.filterNotNull(): List<T> {
    val result = List<T>()
    for (item in this) {
        if (item != null) {
            result.add(item)
        }
    }
    return result
}

internal inline fun Iterable<Double>.spread(): DoubleArray {
    return this.toList().toDoubleArray()
}

internal inline fun <reified T> Iterable<T>.spread(): kotlin.Array<T> {
    return this.toList().toTypedArray()
}

/**
 * Promise.prototype.then: the returned deferred settles with the callback's result (a returned
 * deferred is flattened) and fails when the callback throws. A failure of the receiver skips
 * onFulfilled and reaches onRejected, or the returned deferred when there is none.
 */
@OptIn(ExperimentalCoroutinesApi::class)
private fun <T, R> Deferred<T>.chain(
    onFulfilled: (T, CompletableDeferred<R>) -> Unit,
    onRejected: ((Throwable, CompletableDeferred<R>) -> Unit)?
): Deferred<R> {
    val result = CompletableDeferred<R>()
    this.invokeOnCompletion { cause ->
        try {
            if (cause == null) {
                onFulfilled(this.getCompleted(), result)
            } else if (onRejected != null) {
                onRejected(cause, result)
            } else {
                result.completeExceptionally(cause)
            }
        } catch (e: Throwable) {
            result.completeExceptionally(e)
        }
    }
    return result
}

private fun <R> Deferred<R>.settle(target: CompletableDeferred<R>) {
    chain<R, Unit>({ v, _ -> target.complete(v) }, { e, _ -> target.completeExceptionally(e) })
}

internal fun <T, R> Deferred<T>.then(onFulfilled: (T) -> R): Deferred<R> {
    return chain({ v, r -> r.complete(onFulfilled(v)) }, null)
}

@JvmName("thenFlatten")
internal fun <T, R> Deferred<T>.then(onFulfilled: (T) -> Deferred<R>): Deferred<R> {
    return chain({ v, r -> onFulfilled(v).settle(r) }, null)
}

internal fun <T, R> Deferred<T>.then(onFulfilled: () -> R): Deferred<R> {
    return chain({ _, r -> r.complete(onFulfilled()) }, null)
}

@JvmName("thenFlatten0")
internal fun <T, R> Deferred<T>.then(onFulfilled: () -> Deferred<R>): Deferred<R> {
    return chain({ _, r -> onFulfilled().settle(r) }, null)
}

internal fun <T, R> Deferred<T>.then(
    onFulfilled: (T) -> R,
    onRejected: (alphaTab.core.ecmaScript.Error) -> R
): Deferred<R> {
    return chain({ v, r -> r.complete(onFulfilled(v)) }, { e, r -> r.complete(onRejected(e)) })
}

internal fun <T, R> Deferred<T>.then(
    onFulfilled: () -> R,
    onRejected: (alphaTab.core.ecmaScript.Error) -> R
): Deferred<R> {
    return chain({ _, r -> r.complete(onFulfilled()) }, { e, r -> r.complete(onRejected(e)) })
}

internal fun <T> Deferred<T>.catch(callback: (alphaTab.core.ecmaScript.Error) -> Unit): Deferred<T> {
    this.invokeOnCompletion {
        if (it != null) {
            callback(it)
        }
    }
    return this
}

internal inline fun Throwable.cause(): Throwable? {
    return this.cause
}

internal inline fun Throwable.stack(): String {
    return this.stackTraceToString()
}

internal inline fun Double.toFixed(decimals: Double): String {
    return String.format("%.${decimals.toInt()}f", this);
}

internal inline fun String.localeCompare(other: String): Double {
    return this.compareTo(other).toDouble()
}

internal fun Any?.toLong(): Long {
    if (this is Long) {
        return this
    }
    if (this == null) {
        throw ClassCastException("Cannot cast null to long")
    }
    throw ClassCastException("Cannot cast ${this::class.simpleName} to long")
}
