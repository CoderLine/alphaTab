@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core.ecmaScript

import java.nio.ByteOrder

internal class DataView {
    private val _littleEndianBufferView: java.nio.ByteBuffer
    private val _bigEndianBufferView: java.nio.ByteBuffer

    private val _byteOffset: Int
    private val _byteLength: Int

    val buffer: ArrayBuffer
    val byteOffset: Double
        get() = _byteOffset.toDouble()
    val byteLength: Double
        get() = _byteLength.toDouble()

    constructor(buffer: ArrayBuffer) {
        this.buffer = buffer
        _byteOffset = 0
        _byteLength = buffer.size
        this._littleEndianBufferView =
            java.nio.ByteBuffer.wrap(buffer.asByteArray()).order(ByteOrder.LITTLE_ENDIAN)
        this._bigEndianBufferView =
            java.nio.ByteBuffer.wrap(buffer.asByteArray()).order(ByteOrder.BIG_ENDIAN)

    }

    constructor(buffer: ArrayBuffer, byteOffset: Double) :
        this(buffer, byteOffset, buffer.size - byteOffset)

    constructor(buffer: ArrayBuffer, byteOffset: Double, byteLength: Double) {
        if (byteOffset < 0 || byteLength < 0 || byteOffset + byteLength > buffer.size) {
            throw RangeError("Invalid DataView length $byteLength")
        }
        this.buffer = buffer
        _byteOffset = byteOffset.toInt()
        _byteLength = byteLength.toInt()
        this._littleEndianBufferView =
            java.nio.ByteBuffer.wrap(buffer.asByteArray(), _byteOffset, _byteLength)
                .order(ByteOrder.LITTLE_ENDIAN)
        this._bigEndianBufferView =
            java.nio.ByteBuffer.wrap(buffer.asByteArray(), _byteOffset, _byteLength)
                .order(ByteOrder.BIG_ENDIAN)
    }

    private fun view(littleEndian: Boolean): java.nio.ByteBuffer {
        return if (littleEndian) _littleEndianBufferView else _bigEndianBufferView
    }

    private fun position(index: Double, size: Int): Int {
        if (index < 0 || index + size > _byteLength) {
            throw RangeError("Offset is outside the bounds of the DataView")
        }
        return _byteOffset + index.toInt()
    }

    fun getInt8(index: Double): Double {
        return _littleEndianBufferView.get(position(index, 1)).toDouble()
    }

    fun getUint8(index: Double): Double {
        return (_littleEndianBufferView.get(position(index, 1)).toInt() and 0xFF).toDouble()
    }

    fun getInt16(index: Double, littleEndian: Boolean = false): Double {
        return view(littleEndian).getShort(position(index, 2)).toDouble()
    }

    fun getUint16(index: Double, littleEndian: Boolean = false): Double {
        return (view(littleEndian).getShort(position(index, 2)).toInt() and 0xFFFF).toDouble()
    }

    fun getInt32(index: Double, littleEndian: Boolean = false): Double {
        return view(littleEndian).getInt(position(index, 4)).toDouble()
    }

    fun getUint32(index: Double, littleEndian: Boolean = false): Double {
        return (view(littleEndian).getInt(position(index, 4)).toLong() and 0xFFFFFFFFL).toDouble()
    }

    fun getFloat32(index: Double, littleEndian: Boolean = false): Double {
        return view(littleEndian).getFloat(position(index, 4)).toDouble()
    }

    fun getFloat64(index: Double, littleEndian: Boolean = false): Double {
        return view(littleEndian).getDouble(position(index, 8))
    }

    fun setInt8(index: Double, value: Double) {
        _littleEndianBufferView.put(position(index, 1), value.toLong().toByte())
    }

    fun setUint8(index: Double, value: Double) {
        _littleEndianBufferView.put(position(index, 1), value.toLong().toByte())
    }

    fun setInt16(index: Double, value: Double, littleEndian: Boolean = false) {
        view(littleEndian).putShort(position(index, 2), value.toLong().toShort())
    }

    fun setUint16(index: Double, value: Double, littleEndian: Boolean = false) {
        view(littleEndian).putShort(position(index, 2), value.toLong().toShort())
    }

    fun setInt32(index: Double, value: Double, littleEndian: Boolean = false) {
        view(littleEndian).putInt(position(index, 4), value.toLong().toInt())
    }

    fun setUint32(index: Double, value: Double, littleEndian: Boolean = false) {
        view(littleEndian).putInt(position(index, 4), value.toLong().toInt())
    }

    fun setFloat32(index: Double, value: Double, littleEndian: Boolean = false) {
        view(littleEndian).putFloat(position(index, 4), value.toFloat())
    }

    fun setFloat64(index: Double, value: Double, littleEndian: Boolean = false) {
        view(littleEndian).putDouble(position(index, 8), value)
    }
}
