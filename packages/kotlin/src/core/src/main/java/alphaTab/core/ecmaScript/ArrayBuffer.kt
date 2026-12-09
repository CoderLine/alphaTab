package alphaTab.core.ecmaScript

@ExperimentalUnsignedTypes
internal typealias ArrayBuffer = UByteArray

/** `new ArrayBuffer(byteLength)`: a zero-filled buffer. */
@ExperimentalUnsignedTypes
internal fun ArrayBuffer(byteLength: Double): ArrayBuffer = UByteArray(byteLength.toInt())
