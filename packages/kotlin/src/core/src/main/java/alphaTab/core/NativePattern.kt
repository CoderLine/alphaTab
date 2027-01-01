package alphaTab.core

import java.util.concurrent.ConcurrentHashMap
import java.util.regex.Pattern

internal class NativePattern(source: String, ignoresCase: Boolean) {
    companion object {
        private val kept = ConcurrentHashMap<String, NativePattern>()

        fun keep(key: String, create: () -> NativePattern): NativePattern = kept.getOrPut(key, create)
    }

    private val _pattern =
        Pattern.compile(source, if (ignoresCase) Pattern.CASE_INSENSITIVE or Pattern.UNICODE_CASE else 0)

    fun find(text: String, from: Int): IntArray? {
        val match = _pattern.matcher(text)
        if (!match.find(from)) {
            return null
        }
        return IntArray((match.groupCount() + 1) * 2) { if (it % 2 == 0) match.start(it / 2) else match.end(it / 2) }
    }
}
