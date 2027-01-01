@file:Suppress("NOTHING_TO_INLINE")

package alphaTab.core

internal object TextsPartials {
    inline fun unitAt(text: String, index: Int): Int = text[index].code

    fun part(text: String, from: Int, to: Int): String = text.substring(from, to)

    fun find(text: String, part: String, from: Int): Int = text.indexOf(part, from)

    fun _ofUnit(unit: Int): String = unit.toChar().toString()
}
