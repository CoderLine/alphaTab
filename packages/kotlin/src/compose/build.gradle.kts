import com.vanniktech.maven.publish.AndroidSingleVariantLibrary
import com.vanniktech.maven.publish.JavadocJar
import com.vanniktech.maven.publish.SourcesJar
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.tasks.KotlinCompile

plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.jetbrains.kotlin.compose)
    alias(libs.plugins.dokka)
    alias(libs.plugins.mavenPublish)
}

val javaVersion = JavaVersion.VERSION_17
var jvmTargetVersion = JvmTarget.JVM_17

kotlin {
    compilerOptions {
        jvmTarget.set(jvmTargetVersion)
        moduleName.set("alphaTab-compose")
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
    namespace = "${project.group}.compose"
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        minSdk = 26
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        aarMetadata {
            minCompileSdk {
                version = release(37) { minorApiLevel = 1 }
            }
        }
    }

    buildFeatures {
        compose = true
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
}

evaluationDependsOn(":android")
val androidControl = project(":android")

evaluationDependsOn(":core")
val core = project(":core")

// The Compose control attaches to internal members of the core, like the Android view does.
tasks.withType<KotlinCompile>().configureEach {
    friendPaths.from(core.tasks.named("jar"))
}

dependencies {
    api(androidControl)
    constraints {
        // published under the artifact id set in the mavenPublishing block of :android
        api("${androidControl.group}:alphaTab") {
            version {
                strictly(androidControl.version.toString())
            }
        }
    }

    val composeBom = platform(libs.androidx.compose.bom)
    api(composeBom)
    api(libs.androidx.compose.foundation)
    api(libs.androidx.compose.ui)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.kotlinx.coroutines.core)

    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)

    androidTestImplementation(composeBom)
    androidTestImplementation(libs.androidx.junit)
    androidTestImplementation(libs.androidx.test.core)
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.activity.compose)
    debugImplementation(composeBom)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
}

mavenPublishing {
    coordinates(group.toString(), "alphaTab-compose", version.toString())
    configure(
        AndroidSingleVariantLibrary(
            javadocJar = JavadocJar.Dokka("dokkaGeneratePublicationHtml"),
            sourcesJar = SourcesJar.Sources(),
            variant = "release"
        )
    )
    pom {
        name = "alphaTab-compose"
    }
}
