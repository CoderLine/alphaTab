@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core.ecmaScript

internal typealias ArrayBuffer = UByteArray

/** `new ArrayBuffer(byteLength)`: a zero-filled buffer. */
internal fun ArrayBuffer(byteLength: Double): ArrayBuffer = UByteArray(byteLength.toInt())
