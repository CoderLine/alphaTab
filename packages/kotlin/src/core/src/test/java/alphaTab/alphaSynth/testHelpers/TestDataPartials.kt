package alphaTab.alphaSynth.testHelpers

import alphaTab.TestPlatformPartials
import alphaTab.core.ecmaScript.Uint8Array

internal object TestDataPartials {
    fun loadBytes(path: String): Uint8Array = TestPlatformPartials.loadFileSync("../alphasynth/$path")
}
