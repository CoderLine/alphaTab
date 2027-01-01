import com.vanniktech.maven.publish.JavadocJar
import com.vanniktech.maven.publish.KotlinJvm
import com.vanniktech.maven.publish.SourcesJar
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.jetbrains.kotlin.jvm)
    `java-library`
    alias(libs.plugins.mavenPublish)
    alias(libs.plugins.animalsniffer)
    alias(libs.plugins.metalava)
}

val javaVersion = JavaVersion.VERSION_17

java {
    sourceCompatibility = javaVersion
    targetCompatibility = javaVersion
}

tasks.withType<JavaCompile>().configureEach {
    options.release.set(17)
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
        moduleName.set("alphaTab-core")
        freeCompilerArgs.addAll(
            listOf(
                // compile against the Java 17 class library, not the one of the JDK running Gradle
                "-Xjdk-release=17",
                "-Xno-call-assertions",
                "-Xno-receiver-assertions",
                "-Xno-param-assertions"
            )
        )
    }
}

sourceSets {
    main {
        kotlin.srcDirs("src/main-generated/java")
    }
    test {
        kotlin.srcDirs("src/test-generated/java")
    }
}

dependencies {
    implementation(libs.kotlinx.coroutines.core)
    // JVM applications initialize the native alphaSkia library themselves (e.g. AlphaSkiaLinux)
    api(libs.alphaskia)

    testImplementation(libs.junit)
    testImplementation(libs.alphaskia.macos)
    testImplementation(libs.alphaskia.linux)
    testImplementation(libs.alphaskia.windows)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.klaxon)

    // the core also runs on Android (minSdk of the alphaTab AAR)
    signature(libs.gummybears.api26) {
        artifact {
            type = "signature"
        }
    }
}

tasks.withType<Test>().configureEach {
    // A language with a decimal comma: no text the library writes or reads may depend on it.
    systemProperty("user.language", "de")
    systemProperty("user.country", "DE")

    // Test classes share static state, so parallelism is only by process: each fork runs its
    // classes sequentially. Locally a single fork keeps memory use low.
    if (providers.environmentVariable("CI").orNull == "true") {
        maxParallelForks = 3
        // The tests are short-lived: C2 compilation of every fork costs more CPU than it saves,
        // which starves the parallel forks on a 4-core runner.
        jvmArgs("-XX:TieredStopAtLevel=1")
    }
}

animalsniffer {
    sourceSets = listOf(project.sourceSets.main.get())
}

metalava {
    // without the JDK, the base types of its classes are unknown, e.g. that a List is an Iterable
    arguments.addAll("--jdk-home", System.getProperty("java.home"))
}

mavenPublishing {
    coordinates(group.toString(), "alphaTab-core", version.toString())
    configure(KotlinJvm(javadocJar = JavadocJar.Empty(), sourcesJar = SourcesJar.Sources()))
    pom {
        name = "alphaTab-core"
    }
}
