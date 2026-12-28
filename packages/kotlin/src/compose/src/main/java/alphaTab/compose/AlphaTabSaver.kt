package alphaTab.compose

import alphaTab.AlphaTabSource
import alphaTab.AlphaTabSourceKind
import androidx.compose.runtime.saveable.Saver

/**
 * Saves URL, asset and alphaTex sources for `rememberSaveable`; other sources are not saved, so
 * after a process death the app has to provide them again.
 *
 * ```kotlin
 * var source by rememberSaveable(stateSaver = AlphaTabSource.Saver) {
 *     mutableStateOf<AlphaTabSource?>(AlphaTabSource.asset("song.gp"))
 * }
 * ```
 * @since 1.10.0
 */
public val AlphaTabSource.Companion.Saver: Saver<AlphaTabSource?, Any>
    get() = SourceSaver

private val SourceSaver: Saver<AlphaTabSource?, Any> = Saver(
    save = { source ->
        when (source?.kind) {
            AlphaTabSourceKind.Url, AlphaTabSourceKind.Asset, AlphaTabSourceKind.Tex ->
                arrayListOf<Any>(source.kind.value, source.value as String)

            else -> null
        }
    },
    restore = { saved ->
        val list = saved as List<*>
        val value = list[1] as String
        when (AlphaTabSourceKind.fromValue((list[0] as Int).toDouble())) {
            AlphaTabSourceKind.Url -> AlphaTabSource.url(value)
            AlphaTabSourceKind.Asset -> AlphaTabSource.asset(value)
            AlphaTabSourceKind.Tex -> AlphaTabSource.tex(value)
            else -> null
        }
    }
)
