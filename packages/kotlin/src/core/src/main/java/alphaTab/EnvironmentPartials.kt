package alphaTab

import alphaTab.platform.jvm.JavaThreadAlphaTabRendererWorker
import alphaTab.platform.worker.IAlphaTabWorkerGlobalScope
import alphaTab.platform.worker.IAlphaTabWorkerMessage
import alphaTab.synth.AudioExportOptions


internal class EnvironmentPartials {
    companion object {
        /**
         * Prints additional information about the host platform (e.g. the Android device).
         */
        internal var printHostInfo: ((print: (message: String) -> Unit) -> Unit)? = null

        internal fun _createPlatformSpecificRenderEngines(engines: alphaTab.collections.Map<String, RenderEngineFactory>) {
            engines.set(
                "default",
                engines.get("skia")!!
            )
        }

        internal fun _printPlatformInfo(print: (message: String) -> Unit) {
            print("OS Name: ${System.getProperty("os.name")}");
            print("OS Version: ${System.getProperty("os.version")}");
            printHostInfo?.invoke(print)
        }

        internal inline fun <reified T> getGlobalWorkerScope(): IAlphaTabWorkerGlobalScope<T> {
            @Suppress("UNCHECKED_CAST")
            return when (T::class) {
                IAlphaTabWorkerMessage::class -> JavaThreadAlphaTabRendererWorker.currentThreadWorker as IAlphaTabWorkerGlobalScope<T>
                else -> throw UnsupportedOperationException("Unsupported worker scope kind ${T::class::qualifiedName}")
            }
        }
    }
}
