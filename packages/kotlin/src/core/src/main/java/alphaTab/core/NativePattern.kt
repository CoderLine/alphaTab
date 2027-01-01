package alphaTab.core

import java.util.concurrent.ConcurrentHashMap
import java.util.regex.Pattern

private val compiled = ConcurrentHashMap<Pair<String, String>, Pattern>()

internal class NativePattern(source: String, flags: String) {
    private val _pattern = compiled.getOrPut(Pair(source, flags)) {
        Pattern.compile(source, flags.sumOf {
            when (it) {
                'i' -> Pattern.CASE_INSENSITIVE
                'm' -> Pattern.MULTILINE
                's' -> Pattern.DOTALL
                else -> 0
            }
        })
    }

    fun find(text: String, from: Int): IntArray? {
        val match = _pattern.matcher(text)
        if (!match.find(from)) {
            return null
        }
        return IntArray((match.groupCount() + 1) * 2) { if (it % 2 == 0) match.start(it / 2) else match.end(it / 2) }
    }
}
