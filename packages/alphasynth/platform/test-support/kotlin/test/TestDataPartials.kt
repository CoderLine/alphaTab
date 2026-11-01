package alphaTab.alphaSynth.testHelpers

import alphaTab.core.ecmaScript.Uint8Array
import java.io.File
import java.io.IOException
import java.nio.file.Paths
import org.junit.Assume

/**
 * Platform half of the transpiled `TestData` fixture loader: paths are relative to the
 * `packages/alphasynth` directory, taken from `ALPHASYNTH_PACKAGE_ROOT` or found by walking up
 * from the working directory.
 */
@ExperimentalUnsignedTypes
internal class TestDataPartials {
    companion object {
        private val packageRoot: String by lazy {
            val fromEnv = System.getenv("ALPHASYNTH_PACKAGE_ROOT")
            if (!fromEnv.isNullOrEmpty()) {
                return@lazy fromEnv
            }
            var dir: File? = Paths.get("").toAbsolutePath().toFile()
            while (dir != null) {
                val candidate = File(File(dir, "packages"), "alphasynth")
                if (File(candidate, "test-data").isDirectory) {
                    return@lazy candidate.path
                }
                dir = dir.parentFile
            }
            throw IOException("packages/alphasynth not found; set ALPHASYNTH_PACKAGE_ROOT")
        }

        fun loadBytes(path: String): Uint8Array {
            return Uint8Array(File(packageRoot, path).readBytes().asUByteArray())
        }

        fun skipIfMissing(path: String) {
            Assume.assumeTrue(
                "$path is missing; provide it with `npm run test-data -w packages/alphasynth`",
                File(packageRoot, path).isFile
            )
        }
    }
}
