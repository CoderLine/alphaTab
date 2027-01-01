@file:Suppress("NOTHING_TO_INLINE")
@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core

import alphaTab.collections.List
import alphaTab.core.ecmaScript.RegExp
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import java.math.BigDecimal
import java.math.RoundingMode
import java.nio.charset.Charset
import kotlin.coroutines.CoroutineContext
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.suspendCoroutine

internal fun String.substr(startIndex: Double, length: Double = Double.POSITIVE_INFINITY): String {
    return Texts.substr(this, startIndex, length)
}

internal fun String.splitBy(separator: String): List<String> {
    return Texts.split(this, separator)
}

internal fun String.splitBy(pattern: RegExp): List<String> {
    return pattern.split(this)
}

internal fun String.replace(pattern: RegExp, replacement: String): String {
    return pattern.replace(this, replacement)
}

// takes the place of the function of Kotlin, which replaces every occurrence
internal fun String.replace(before: String, after: String): String {
    return Texts.replace(this, before, after)
}

internal fun String.replace(
    pattern: RegExp,
    replacement: (match: String, group1: String) -> String
): String {
    return pattern.replaceBy(this, replacement)
}
internal fun String.replace(
    pattern: RegExp,
    replacement: (match: String) -> String
): String {
    return pattern.replaceBy(this) { match, _ -> replacement(match) }
}

internal fun String.indexOfInDouble(item: String, startIndex: Double = 0.0): Double {
    return Texts.indexOf(this, item, startIndex).toDouble()
}

internal fun Double.toInvariantString(base: Double): String {
    return Numbers.toRadix(this, base)
}

internal fun Double.toInvariantString(): String {
    return Numbers.toText(this)
}

internal inline fun Int.toInvariantString(): String {
    return this.toString()
}

internal inline fun IAlphaTabEnum.toInvariantString(): String {
    return this.value.toString()
}

internal fun Double.toFixed(decimals: Double): String {
    return if (!this.isFinite()) this.toInvariantString()
    else BigDecimal(this).setScale(decimals.toInt(), RoundingMode.HALF_UP).toPlainString()
}

internal inline fun String.lastIndexOfInDouble(item: String): Double {
    return this.lastIndexOf(item).toDouble()
}

internal inline fun String.localeCompare(other: String): Double {
    return this.compareTo(other).toDouble()
}

internal inline operator fun Double.plus(str: String): String {
    return this.toInvariantString() + str
}

internal fun String.charAt(index: Double): String {
    return Texts.charAt(this, index)
}

internal inline fun String.charCodeAt(index: Int): Double {
    return this[index].code.toDouble()
}

internal inline fun String.charCodeAt(index: Double): Double {
    return Texts.charCodeAt(this, index)
}

internal inline fun String.split(delimiter: String): List<String> {
    return alphaTab.core.ecmaScript.Array.from(this.split(delimiters = arrayOf(delimiter), ignoreCase = false, limit = 0))
}

internal fun String.substring(startIndex: Double, endIndex: Double = Double.POSITIVE_INFINITY): String {
    return Texts.substring(this, startIndex, endIndex)
}

internal inline operator fun String.get(index: Double): Char {
    return this[index.toInt()]
}

internal fun String.replaceAll(before: String, after: String): String {
    return Texts.replaceAll(this, before, after)
}

internal inline fun String.replaceAll(search: RegExp, after: String): String {
    return this.replace(search, after)
}

internal inline fun String.replaceAll(
    search: RegExp,
    noinline replacement: (match: String) -> String
): String {
    return this.replace(search, replacement)
}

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

internal fun Any?.toLong(): Long {
    if (this is Long) {
        return this
    }
    if (this == null) {
        throw ClassCastException("Cannot cast null to long")
    }
    throw ClassCastException("Cannot cast ${this::class.simpleName} to long")
}

internal inline fun Int?.toDouble(): Double? {
    return this?.toDouble()
}

internal class Globals {
    companion object {
        val console = Console()

        const val Infinity: Double = Double.POSITIVE_INFINITY
        const val NaN: Double = Double.NaN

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

/** Promise.prototype.catch: the returned deferred settles after the callback, with `null` if there was an error. */
internal fun <T> Deferred<T>.catch(callback: (alphaTab.core.ecmaScript.Error) -> Unit): Deferred<T?> {
    return chain({ v, r -> r.complete(v) }, { e, r ->
        callback(e)
        r.complete(null)
    })
}

internal fun String.repeat(count: Double): String {
    return Texts.repeat(this, count)
}

internal fun String.padStart(length: Double, pad: String): String {
    return Texts.padStart(this, length, pad)
}

// The next three take the place of functions of Kotlin with another idea of white space.
internal fun String.trim(): String {
    return Texts.trim(this)
}

internal fun String.trimStart(): String {
    return Texts.trimStart(this)
}

internal fun String.trimEnd(): String {
    return Texts.trimEnd(this)
}

internal val Throwable.stack: String
    get() = this.stackTraceToString()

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

internal class IteratorIterable<T>(private val iterator: Iterator<T>) : Iterable<T> {
    override fun iterator(): Iterator<T> {
        return iterator
    }
}

internal inline fun Iterator<Double>.spread(): DoubleArray {
    return IteratorIterable(this).toList().toDoubleArray()
}

internal inline fun <reified T> Iterator<T>.spread(): kotlin.Array<T> {
    return IteratorIterable(this).toList().toTypedArray()
}

internal inline fun Throwable.cause(): Throwable? {
    return this.cause
}

internal inline fun Throwable.stack(): String {
    return this.stackTraceToString()
}
