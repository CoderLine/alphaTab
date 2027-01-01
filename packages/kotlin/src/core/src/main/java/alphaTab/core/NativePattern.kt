package alphaTab.core

import java.util.regex.Pattern

internal class NativePattern(source: String, ignoresCase: Boolean) {
    private val _pattern = Pattern.compile(source, if (ignoresCase) Pattern.CASE_INSENSITIVE else 0)

    fun find(text: String, from: Int): IntArray? {
        val match = _pattern.matcher(text)
        if (!match.find(from)) {
            return null
        }
        val hasGroup = match.groupCount() > 0 && match.group(1) != null
        return intArrayOf(
            match.start(), match.end(),
            if (hasGroup) match.start(1) else 0, if (hasGroup) match.end(1) else 0
        )
    }
}
