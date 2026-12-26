package alphaTab.platform.android

import alphaTab.AlphaTabApiBase
import alphaTab.AlphaTabView
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider

/** Keeps the engine of an [AlphaTabView] across configuration changes and destroys it when cleared. */
internal class AlphaTabEngineHolder : ViewModel() {
    var api: AlphaTabApiBase<AlphaTabView>? = null

    fun destroyApi() {
        api?.destroy()
        api = null
    }

    override fun onCleared() {
        destroyApi()
    }

    object Factory : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = AlphaTabEngineHolder() as T
    }
}
