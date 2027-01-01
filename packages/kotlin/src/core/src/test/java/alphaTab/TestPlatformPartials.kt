package alphaTab

import alphaTab.collections.DoubleBooleanMap
import alphaTab.collections.DoubleDoubleMap
import alphaTab.collections.DoubleObjectMap
import alphaTab.collections.List
import alphaTab.collections.Map
import alphaTab.collections.ObjectBooleanMap
import alphaTab.collections.ObjectDoubleMap
import alphaTab.core.Enums
import alphaTab.core.IArrayTuple
import alphaTab.core.ecmaScript.Uint8Array
import alphaTab.importer.alphaTex.AlphaTexAstNode
import alphaTab.importer.alphaTex.AlphaTexDiagnostic
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.File
import java.io.IOException
import kotlin.reflect.KClass

@Suppress("UNCHECKED_CAST")
internal object TestPlatformPartials {
    private val packageRoot: File by lazy {
        val repository = generateSequence(File("").absoluteFile) { it.parentFile }.find { File(it, ".git").exists() }
            ?: throw IOException("No repository above ${File("").absolutePath}")
        File(repository, "packages/alphatab")
    }

    fun loadFileSync(path: String): Uint8Array = Uint8Array(File(packageRoot, path).readBytes())

    fun saveFile(name: String, data: Uint8Array) {
        val file = File(packageRoot, name)
        file.parentFile.mkdirs()
        file.writeBytes(data.map { it.toByte() }.toByteArray())
    }

    fun deleteFile(name: String) {
        File(packageRoot, name).delete()
    }

    fun listDirectory(path: String): List<String> =
        List(*File(packageRoot, path).listFiles()!!.filter { it.isFile }.map { it.name }.toTypedArray())

    private val timers = CoroutineScope(Dispatchers.Default)

    fun throttle(action: () -> Unit, delay: Double): () -> Unit {
        var last: Job? = null
        return {
            last?.cancel()
            last = timers.launch {
                delay(delay.toLong())
                action()
            }
        }
    }

    fun isInstance(value: Any?, type: Any?): Boolean = (type as KClass<*>).isInstance(value)

    fun elementsOf(value: Any?): Iterable<Any?>? = value as? Iterable<Any?>

    fun entriesOf(map: Any?): Iterable<IArrayTuple<Any?, Any?>> = when (map) {
        is DoubleBooleanMap -> map.entries()
        is DoubleDoubleMap -> map.entries()
        is DoubleObjectMap<*> -> map.entries()
        is ObjectBooleanMap<*> -> map.entries()
        is ObjectDoubleMap<*> -> map.entries()
        else -> (map as Map<*, *>).entries()
    } as Iterable<IArrayTuple<Any?, Any?>>

    fun getConstructorName(value: Any?): String = value!!.javaClass.simpleName

    fun <T> enumValues(type: Any?): List<T> = List(*Enums.values(type)) as List<T>
}

internal object AlphaTexAstNodePluginPartials {
    fun test(value: Any?): Boolean = value is AlphaTexAstNode
}

internal object AlphaTexDiagnosticPluginPartials {
    fun test(value: Any?): Boolean = value is AlphaTexDiagnostic
}
