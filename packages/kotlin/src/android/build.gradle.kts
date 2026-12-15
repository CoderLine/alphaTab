import com.vanniktech.maven.publish.AndroidSingleVariantLibrary
import com.vanniktech.maven.publish.JavadocJar
import com.vanniktech.maven.publish.SourcesJar
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.tasks.KotlinCompile

plugins {
    // AGP 9+ has built-in Kotlin support; a separate kotlin-android plugin is no
    // longer applied. See https://issuetracker.google.com/438678642.
    alias(libs.plugins.android.library)
    alias(libs.plugins.dokka)
    alias(libs.plugins.mavenPublish)
}

val javaVersion = JavaVersion.VERSION_17;
var jvmTargetVersion = JvmTarget.JVM_17

kotlin {
    compilerOptions {
        jvmTarget.set(jvmTargetVersion)
        moduleName.set("alphaTab-android")
        freeCompilerArgs.addAll(
            listOf(
                "-Xno-call-assertions",
                "-Xno-receiver-assertions",
                "-Xno-param-assertions"
            )
        )
    }
}

android {
    namespace = project.group.toString()
    compileSdk = 37

    defaultConfig {
        minSdk = 26
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        aarMetadata {
            minCompileSdk = 37
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }
    testOptions {
        unitTests.isIncludeAndroidResources = true
    }
    compileOptions {
        sourceCompatibility = javaVersion
        targetCompatibility = javaVersion
    }

    sourceSets {
        getByName("main") {
            assets.srcDirs(
                "../../../alphatab/font/bravura"
            )
        }
    }

    // Bravura.otf ships with its licence (Bravura-OFL.txt) and Bravura-FONTLOG.txt, which the font asks to be
    // distributed along with it; the other formats, the metadata and the OFL FAQ stay out.
    androidResources {
        ignoreAssetsPattern = (arrayOf(
            "eot",
            "ttf",
            "svg",
            "woff",
            "woff2",
            "json",
            "md",
            "sf2"
        //noinspection WrongGradleMethod
        ).map { "!*.${it}" } + "!*-FAQ.txt").joinToString(":")
    }
}

evaluationDependsOn(":core")
val core = project(":core")

// The Android integration uses internal members of the core, like AlphaTab.Windows does in C#
// through InternalsVisibleTo. Both artifacts are therefore published and consumed in lockstep.
tasks.withType<KotlinCompile>().configureEach {
    friendPaths.from(core.tasks.named("jar"))
}

dependencies {
    api(core)
    constraints {
        api("${core.group}:alphaTab-core") {
            version {
                strictly(core.version.toString())
            }
        }
    }

    // the default SoundFont; apps playing with a SoundFont of their own exclude it
    implementation(project(":soundfont"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.alphaskia)
    implementation(libs.alphaskia.android)
    implementation(libs.kotlinx.coroutines.core)
    implementation(libs.androidx.lifecycle.runtime)
    implementation(libs.androidx.lifecycle.viewmodel)

    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.kotlinx.coroutines.test)

    androidTestImplementation(libs.androidx.junit)
    androidTestImplementation(libs.androidx.test.core)
    androidTestImplementation(libs.androidx.espresso.core)
}

mavenPublishing {
    coordinates(group.toString(), "alphaTab", version.toString())
    configure(
        AndroidSingleVariantLibrary(
            javadocJar = JavadocJar.Dokka("dokkaGeneratePublicationHtml"),
            sourcesJar = SourcesJar.Sources(),
            variant = "release"
        )
    )
    pom {
        name = "alphaTab"
        licenses {
            license {
                name = "OFL-1.1"
                url = "https://openfontlicense.org/open-font-license-official-text/"
                comments = "Applies to the Bravura font, the asset Bravura.otf (licence text: the asset Bravura-OFL.txt)."
            }
        }
    }
}
