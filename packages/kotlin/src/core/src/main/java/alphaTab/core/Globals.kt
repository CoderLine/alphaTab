@file:Suppress("NOTHING_TO_INLINE")

package alphaTab.core

import alphaTab.collections.ArrayListWithRemoveRange
import alphaTab.collections.List
import alphaTab.collections.MapEntry
import alphaTab.core.ecmaScript.ArrayBuffer
import alphaTab.core.ecmaScript.RegExp
import alphaTab.core.ecmaScript.Set
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.charset.Charset
import java.text.DecimalFormat
import kotlin.coroutines.CoroutineContext
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.suspendCoroutine
import kotlin.math.truncate

@ExperimentalUnsignedTypes
internal inline fun UByteArray.decodeToFloatArray(): FloatArray {
    val fb = ByteBuffer.wrap(this.toByteArray()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer();
    val fa = FloatArray(fb.limit())
    fb.get(fa)
    return fa
}

@ExperimentalUnsignedTypes
internal inline fun UByteArray.decodeToDoubleArray(): DoubleArray {
    val db = ByteBuffer.wrap(this.toByteArray()).order(ByteOrder.LITTLE_ENDIAN).asDoubleBuffer();
    val da = DoubleArray(db.limit())
    db.get(da)
    return da
}

internal inline fun <T : Comparable<T>> List<T>.sort(): List<T> {
    return this.sort { a, b ->
        a.compareTo(b).toDouble()
    }
}

internal inline fun String.substr(startIndex: Double, length: Double): String {
    return this.substring(startIndex.toInt(), (startIndex + length).toInt())
}

internal inline fun String.substr(startIndex: Double): String {
    return this.substring(startIndex.toInt())
}

internal inline fun String.splitBy(separator: String): List<String> {
    return List(this.split(separator))
}

internal fun String.splitBy(pattern: RegExp): List<String> {
    return pattern.split(this)
}

internal inline fun String.replace(pattern: RegExp, replacement: String): String {
    return pattern.replace(this, replacement)
}

internal fun String.replace(
    pattern: RegExp,
    replacement: (match: String, group1: String) -> String
): String {
    return pattern.replace(this, replacement)
}
internal fun String.replace(
    pattern: RegExp,
    replacement: (match: String) -> String
): String {
    return pattern.replace(this, replacement)
}

internal inline fun String.indexOfInDouble(item: String): Double {
    return this.indexOf(item).toDouble()
}

internal inline fun String.indexOfInDouble(item: String, startIndex: Double): Double {
    return this.indexOf(item, startIndex.toInt()).toDouble()
}

internal fun Double.toInvariantString(base: Double): String {
    return this.toInt().toString(base.toInt())
}


var invariantDoubleFormat = DecimalFormat().apply {
    this.minimumFractionDigits = 0
    this.maximumFractionDigits = Int.MAX_VALUE
    this.decimalFormatSymbols.decimalSeparator = '.'
    this.isGroupingUsed = false
}

internal fun Double.toInvariantString(): String {
    // TODO: On android/java the DecimalFormat is terribly slow, we need a more efficient
    // mechanism to convert doubles to string.
    val integerPart = this.toInt();
    val fractionalPart = (this - integerPart)
    if (fractionalPart > 0.0000001 || fractionalPart < -0.0000001) {
        return invariantDoubleFormat.format(this)
    }
    return this.toInt().toString();
}

internal inline fun IAlphaTabEnum.toInvariantString(): String {
    return this.value.toString()
}

internal inline fun Double.toFixed(decimals: Double): String {
    return String.format("%.${decimals.toInt()}f", this);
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

internal inline fun String.charAt(index: Double): String {
    return this.substring(index.toInt(), index.toInt() + 1)
}

internal inline fun String.charCodeAt(index: Int): Double {
    return this[index].code.toDouble()
}

internal inline fun String.charCodeAt(index: Double): Double {
    return this[index.toInt()].code.toDouble()
}

internal inline fun String.split(delimiter: String): List<String> {
    return List(this.split(delimiters = arrayOf(delimiter), ignoreCase = false, limit = 0))
}

internal inline fun String.substring(startIndex: Double, endIndex: Double): String {
    return this.substring(startIndex.toInt(), endIndex.toInt())
}

internal inline operator fun String.get(index: Double): Char {
    return this[index.toInt()]
}

internal inline fun String.substring(startIndex: Double): String {
    return this.substring(startIndex.toInt())
}

internal inline fun String.replaceAll(before: String, after: String): String {
    return this.replace(before, after)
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

/**
 * Parses a decimal number with optional sign, fraction and exponent, locale-independent, with optional
 * surrounding whitespace. Unlike ECMAScript, text with trailing characters is NaN.
 */
internal inline fun String.toDoubleOrNaN(): Double {
    return this.toDoubleOrNull() ?: Double.NaN
}

/**
 * Parses an integer in radix 10 (also for radix 0) or 16, locale-independent, with optional surrounding
 * whitespace. In radix 10 the text is read like [toDoubleOrNaN] and truncated towards zero
 * (`"3.5"` gives 3, `"-0.5"` gives -0). Unlike ECMAScript, text with trailing characters is NaN.
 */
internal fun String.toIntOrNaN(radix: Double): Double {
    return when (radix) {
        0.0, 10.0 -> truncate(this.toDoubleOrNaN())
        16.0 -> this.trim().toULongOrNull(16)?.toDouble() ?: Double.NaN
        else -> throw IllegalArgumentException("Radix $radix is not supported")
    }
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

internal fun <T> Deferred<T>.catch(callback: (alphaTab.core.ecmaScript.Error) -> Unit): Deferred<T> {
    this.invokeOnCompletion {
        if (it != null) {
            callback(it)
        }
    }
    return this
}

@OptIn(ExperimentalUnsignedTypes::class)
internal val ArrayBuffer.byteLength: Double
    get() = this.size.toDouble()

internal fun String.repeat(count: Double): String {
    return this.repeat(count.toInt())
}

internal fun String.padStart(length: Double, pad: String): String {
    return this.padStart(length.toInt(), pad[0])
}

internal val Throwable.stack: String
    get() = this.stackTraceToString()

internal inline fun <reified T> List<T>.spread(): Array<T> {
    return _data.toTypedArray();
}

internal inline fun <reified T> List<T?>.filterNotNull(): List<T> {
    return List(_data.filterNotNullTo(ArrayListWithRemoveRange()))
}

internal inline fun <reified TKey, reified TValue, reified TResult> List<MapEntry<TKey, TValue>>.map(
    func: (v: ArrayTuple<TKey, TValue>) -> TResult
): List<TResult> {
    return List(
        _data.map { func(ArrayTuple(it.key, it.value)) }.toCollection(
            ArrayListWithRemoveRange()
        )
    )
}

internal inline fun Set<Double>.spread(): DoubleArray {
    val empty = DoubleArray(this.size.toInt())
    for ((i, v) in this.withIndex()) {
        empty[i] = v
    }
    return empty
}

internal inline fun <reified T> Set<T>.spread(): kotlin.Array<T> {
    val empty = arrayOfNulls<T>(this.size.toInt())
    for ((i, v) in this.withIndex()) {
        empty[i] = v
    }
    @Suppress("UNCHECKED_CAST")
    return empty as kotlin.Array<T>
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

internal inline fun <reified T> List<T>.concat(other: Iterable<T>): List<T> {
    val copy = this.slice()
    copy.push(other)
    return copy
}

@ExperimentalUnsignedTypes
internal fun ArrayBuffer.slice(begin: Double): ArrayBuffer {
    return this.slice(begin, this.size.toDouble())
}

/** Copies the byte range [begin, end); negative indices count from the end like `ArrayBuffer.prototype.slice`. */
@ExperimentalUnsignedTypes
internal fun ArrayBuffer.slice(begin: Double, end: Double): ArrayBuffer {
    val size = this.size
    val s = (if (begin < 0) maxOf(size + begin.toInt(), 0) else minOf(begin.toInt(), size))
    val e = (if (end < 0) maxOf(size + end.toInt(), 0) else minOf(end.toInt(), size))
    return if (e > s) this.copyOfRange(s, e) else ArrayBuffer(0)
}

internal inline fun Throwable.cause(): Throwable? {
    return this.cause
}

internal inline fun Throwable.stack(): String {
    return this.stackTraceToString()
}
