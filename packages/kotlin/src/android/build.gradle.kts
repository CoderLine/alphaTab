import com.android.build.api.variant.HostTestBuilder
import com.vanniktech.maven.publish.AndroidSingleVariantLibrary
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import java.io.FileInputStream
import java.util.Properties

plugins {
    // AGP 9+ has built-in Kotlin support; a separate kotlin-android plugin is no
    // longer applied. See https://issuetracker.google.com/438678642.
    alias(libs.plugins.android.library)
    alias(libs.plugins.dokka)
    alias(libs.plugins.mavenPublish)
    `maven-publish`
    signing
}


val props = Properties()
val propsFile = project.rootProject.file("local.properties")
if (propsFile.exists()) {
    FileInputStream(propsFile).use {
        props.load(it)
    }
}

fun loadSetting(envKey: String, propKey: String, setter: (value: String) -> Unit) {
    if (props.containsKey(propKey)) {
        setter(props.getProperty(propKey))
    } else {
        val env = providers
            .environmentVariable(envKey)
        if (env.isPresent) {
            setter(env.get())
        }
    }
}

var libDescription =
    "alphaTab is a cross platform music notation and guitar tablature rendering library. " +
        "The \"alphaTab.net\" attribution in rendered scores must stay visible, " +
        "see https://alphatab.net/docs/attribution"
var libAuthorId = "danielku15"
var libAuthorName = "Daniel Kuschny"
var libOrgUrl = "https://github.com/coderline"
var libCompany = "CoderLine"
var libVersion = "1.10.0-SNAPSHOT"
var libProjectUrl = "https://github.com/CoderLine/alphaTab"
var libGitUrlHttp = "https://github.com/CoderLine/alphaTab.git"
var libGitUrlGit = "scm:git:git://github.com/CoderLine/alphaTab.git"
var libLicenseSpdx = "MPL-2.0"
var libLicenseUrl = "https://opensource.org/licenses/MPL-2.0"
var libIssuesUrl = "https://github.com/CoderLine/alphaTab/issues"
val libGroup = "net.alphatab"
val libArtifactId = "alphaTab"

loadSetting("ALPHATAB_DESCRIPTION", "alphatabDescription") { libDescription = it }
loadSetting("ALPHATAB_AUTHOR_ID", "alphatabAuthorId") { libAuthorId = it }
loadSetting("ALPHATAB_AUTHOR_NAME", "alphatabAuthorName") { libAuthorName = it }
loadSetting("ALPHATAB_ORG_URL", "alphatabOrgUrl") { libOrgUrl = it }
loadSetting("ALPHATAB_COMPANY", "alphatabCompany") { libCompany = it }
loadSetting("ALPHATAB_VERSION", "alphatabVersion") { libVersion = it }
loadSetting("ALPHATAB_PROJECT_URL", "alphatabProjectUrl") { libProjectUrl = it }
loadSetting("ALPHATAB_GIT_URL_HTTP", "alphatabGitUrlHttp") { libGitUrlHttp = it }
loadSetting("ALPHATAB_GIT_URL_GIT", "alphatabGitUrlGit") { libGitUrlGit = it }
loadSetting("ALPHATAB_LICENSE_SPDX", "alphatabLicenseSpdx") { libLicenseSpdx = it }
loadSetting("ALPHATAB_LICENSE_URL", "alphatabLicenseUrl") { libLicenseUrl = it }
loadSetting("ALPHATAB_ISSUES_URL", "alphatabIssuesUrl") { libIssuesUrl = it }

group = libGroup
version = libVersion

val javaVersion = JavaVersion.VERSION_17;
var jvmTargetVersion = JvmTarget.JVM_17

kotlin {
    compilerOptions {
        jvmTarget.set(jvmTargetVersion)
        freeCompilerArgs.addAll(
            listOf(
                "-Xno-call-assertions",
                "-Xno-receiver-assertions",
                "-Xno-param-assertions"
            )
        )
    }
}

// AGP 9 only generates unit-test tasks for the debug variant by default. Our
// pipeline runs tests against the release variant (matches published artifact),
// so enable the release host unit-test explicitly.
androidComponents {
    beforeVariants(selector().withBuildType("release")) { variantBuilder ->
        variantBuilder.hostTests[HostTestBuilder.UNIT_TEST_TYPE]?.enable = true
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
    compileOptions {
        sourceCompatibility = javaVersion
        targetCompatibility = javaVersion
    }


    sourceSets {
        getByName("main") {
            java.srcDirs("src/main-generated/java")
            kotlin.srcDirs(
                "src/main-generated/java",
                "../../../alphasynth/platform/kotlin/src",
                "../../../alphasynth/platform/kotlin/android"
            )
            assets.srcDirs(
                "../../../alphatab/font/bravura",
                "../../../alphatab/font/sonivox"
            )
        }
        getByName("test") {
            java.srcDirs("src/test-generated/java")
            kotlin.srcDirs(
                "src/test-generated/java",
                "../../../alphasynth/platform/kotlin/test",
                "../../../alphasynth/platform/test-support/kotlin/test"
            )
        }
    }

    androidResources {
        ignoreAssetsPattern = arrayOf(
            "eot",
            "ttf",
            "svg",
            "woff",
            "woff2",
            "json",
            "txt",
            "md"
        //noinspection WrongGradleMethod
        ).joinToString(":") { "!*.${it}" }
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    testImplementation(libs.junit)
    androidTestImplementation(libs.androidx.junit)
    androidTestImplementation(libs.androidx.espresso.core)

    implementation(libs.alphaskia.android)
    implementation(libs.kotlinx.coroutines.core)
    implementation(libs.alphaskia)

    testImplementation(libs.alphaskia.macos)
    testImplementation(libs.alphaskia.linux)
    testImplementation(libs.alphaskia.windows)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.klaxon)
}

publishing {
    repositories {
        maven {
            name = "DistPath"
            url = rootProject.projectDir.resolve("dist").toURI()
        }
    }
}

internal fun Project.findOptionalProperty(propertyName: String) =
    findProperty(propertyName)?.toString()

mavenPublishing {
    publishToMavenCentral(automaticRelease = true)
    coordinates(libGroup, libArtifactId, libVersion)
    signAllPublications()

    configure(
        AndroidSingleVariantLibrary(
            variant = "release",
            sourcesJar = true,
            publishJavadocJar = true
        )
    )

    val inMemoryKeyFile = project.findOptionalProperty("signingInMemoryKeyFile")
    if (inMemoryKeyFile != null) {
        val inMemoryKeyId = project.findOptionalProperty("signingInMemoryKeyId")
        val inMemoryKeyPassword =
            project.findOptionalProperty("signingInMemoryKeyPassword").orEmpty()
        val signing = project.extensions.getByType(SigningExtension::class.java)
        val inMemoryKey = File(inMemoryKeyFile).readText()
        signing.useInMemoryPgpKeys(inMemoryKeyId, inMemoryKey, inMemoryKeyPassword)
    }

    pom {
        name = libArtifactId
        description = libDescription
        url = libProjectUrl
        licenses {
            license {
                name = libLicenseSpdx
                url = libLicenseUrl
            }
        }
        developers {
            developer {
                id = libAuthorId
                name = libAuthorName
                organization = libCompany
                organizationUrl = libOrgUrl
            }
        }
        scm {
            url = libGitUrlHttp
            connection = "scm:git:$libGitUrlGit"
            developerConnection = "scm:git:$libGitUrlGit"
        }
        issueManagement {
            system = "GitHub"
            url = libIssuesUrl
        }
    }
}
