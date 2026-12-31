package alphaTab.core.ecmaScript

// A function, not a constructor: on the JVM a ByteArray constructor clashes with the UByteArray one.
/**
 * Creates a [Uint8Array] wrapping [data] without copying it: changes to the array are visible
 * through the result and the other way around.
 */
@OptIn(ExperimentalUnsignedTypes::class)
public fun Uint8Array(data: ByteArray): Uint8Array = Uint8Array(data.asUByteArray())
