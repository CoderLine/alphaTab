import com.vanniktech.maven.publish.AndroidSingleVariantLibrary
import com.vanniktech.maven.publish.JavadocJar
import com.vanniktech.maven.publish.SourcesJar

plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.mavenPublish)
}

android {
    namespace = "${project.group}.soundfont"
    compileSdk = 37

    defaultConfig {
        minSdk = 26
    }
}

/** Copies [sources] into the folder `alphaTab` of [outputDirectory], the asset folder of the default SoundFont. */
abstract class DefaultSoundFontAssets : DefaultTask() {
    @get:InputFiles
    abstract val sources: ConfigurableFileCollection

    @get:OutputDirectory
    abstract val outputDirectory: DirectoryProperty

    @get:Inject
    abstract val fileSystem: FileSystemOperations

    @TaskAction
    fun copy() {
        fileSystem.sync {
            from(sources)
            into(outputDirectory.dir("alphaTab"))
        }
    }
}

val defaultSoundFontAssets = tasks.register<DefaultSoundFontAssets>("defaultSoundFontAssets") {
    val font = layout.projectDirectory.dir("../../../alphatab/font/generaluser")
    sources.from(
        font.file("default.sf3"),
        font.file("default-LICENSE.txt"),
        font.file("default-README.md")
    )
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(
            defaultSoundFontAssets,
            DefaultSoundFontAssets::outputDirectory
        )
    }
}

mavenPublishing {
    coordinates(group.toString(), "alphaTab-soundfont", version.toString())
    configure(
        // the package holds only the SoundFont asset, there is no API to document
        AndroidSingleVariantLibrary(
            javadocJar = JavadocJar.Empty(),
            sourcesJar = SourcesJar.Sources(),
            variant = "release"
        )
    )
    pom {
        name = "alphaTab-soundfont"
        description =
            "The default SoundFont of alphaTab for Android, the General MIDI subset of GeneralUser GS, " +
                "as the asset alphaTab/default.sf3. A dependency of alphaTab; apps playing with a SoundFont " +
                "of their own exclude it."
        licenses {
            license {
                name = "GeneralUser GS License v2.0"
                url = "https://github.com/mrbumpy409/GeneralUser-GS/blob/684543d5e5efaef08d02be50dcda8d552478fa60/documentation/LICENSE.txt"
                comments = "Applies to the SoundFont, the asset alphaTab/default.sf3."
            }
        }
    }
}
