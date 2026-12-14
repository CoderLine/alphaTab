import org.jetbrains.kotlin.gradle.dsl.JvmTarget

// The demo app of the Android controls. It is not published.
plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.jetbrains.kotlin.compose)
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

android {
    namespace = "net.alphatab.sample"
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        applicationId = "net.alphatab.sample"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = project.version.toString()
    }

    buildFeatures {
        compose = true
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    lint {
        // the sample is never released; the release variant only proves it builds
        checkReleaseBuilds = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation(project(":compose"))

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.core.ktx)
    implementation(libs.kotlinx.coroutines.core)
}

/** Copies the demo score of the website into the assets of the app. */
abstract class CopyDemoScore : DefaultTask() {
    @get:InputFile
    abstract val score: RegularFileProperty

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun copy() {
        val file = score.get().asFile
        file.copyTo(outputDir.get().file(file.name).asFile, overwrite = true)
    }
}

val demoScore = tasks.register<CopyDemoScore>("copyDemoScore") {
    score.set(rootProject.layout.projectDirectory.file("../../../website/static/files/pachelbel-canon-ensemble.gp"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(demoScore, CopyDemoScore::outputDir)
    }
}
