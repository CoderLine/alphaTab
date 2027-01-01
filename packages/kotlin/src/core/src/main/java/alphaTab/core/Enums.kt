package alphaTab.core

/** The type of an enum is passed as its companion object. */
@Suppress("UNCHECKED_CAST")
internal object Enums {
    fun <T> byName(name: String, type: Any?, ignoresCase: Boolean = false): T? where T : IAlphaTabEnum =
        values(type).find { (it as Enum<*>).name.equals(name, ignoresCase) } as T?

    fun <T> byNumber(value: Double, type: Any?): T? where T : IAlphaTabEnum =
        value.toInt().let { number -> values(type).find { it.value == number } as T? }

    fun values(type: Any?): Array<IAlphaTabEnum> = (type as IAlphaTabEnumCompanion<IAlphaTabEnum>).values
}
