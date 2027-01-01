@file:Suppress("NOTHING_TO_INLINE")
@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core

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
