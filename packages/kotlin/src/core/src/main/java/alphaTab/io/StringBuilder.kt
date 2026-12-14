package alphaTab.io

internal class StringBuilder {
    private val _value: kotlin.text.StringBuilder = kotlin.text.StringBuilder()

    public val length: Double
        get() = _value.length.toDouble()

    public fun append(value: String) {
        _value.append(value)
    }

    public fun clear() {
        _value.setLength(0)
    }

    override fun toString(): String {
        return _value.toString()
    }
}
