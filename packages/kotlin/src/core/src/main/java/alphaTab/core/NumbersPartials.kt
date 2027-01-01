package alphaTab.core

internal object NumbersPartials {
    fun _shortest(value: Double): String = value.toString()

    fun _parse(digits: String): Double = java.lang.Double.parseDouble(digits)
}
