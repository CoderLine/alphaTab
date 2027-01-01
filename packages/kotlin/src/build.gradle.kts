import com.vanniktech.maven.publish.MavenPublishBaseExtension
import java.io.FileInputStream
import java.util.Properties
import me.tylerbwong.gradle.metalava.extension.MetalavaExtension
import org.gradle.api.tasks.testing.logging.TestExceptionFormat
import org.gradle.api.tasks.testing.logging.TestLogEvent

plugins {
    alias(libs.plugins.jetbrains.kotlin.android) apply false
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.jetbrains.kotlin.jvm) apply false
    alias(libs.plugins.jetbrains.kotlin.compose) apply false
    alias(libs.plugins.mavenPublish) apply false
    alias(libs.plugins.animalsniffer) apply false
    alias(libs.plugins.metalava) apply false
}

val props = Properties()
val propsFile = rootProject.file("local.properties")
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
        "The alphaTab logo in rendered scores must stay visible, " +
        "see https://alphatab.net/docs/attribution"
var libAuthorId = "danielku15"
var libAuthorName = "Daniel Kuschny"
var libOrgUrl = "https://github.com/coderline"
var libCompany = "CoderLine"
var libVersion = "1.11.0-SNAPSHOT"
var libProjectUrl = "https://github.com/CoderLine/alphaTab"
var libGitUrlHttp = "https://github.com/CoderLine/alphaTab.git"
var libGitUrlGit = "scm:git:git://github.com/CoderLine/alphaTab.git"
var libLicenseSpdx = "MPL-2.0"
var libLicenseUrl = "https://opensource.org/licenses/MPL-2.0"
var libIssuesUrl = "https://github.com/CoderLine/alphaTab/issues"
val libGroup = "net.alphatab"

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

subprojects {
    group = libGroup
    version = libVersion

    tasks.withType<Test>().configureEach {
        // what the tests print and why they fail; --info shows it too, but also the details of every build task
        testLogging {
            events(
                TestLogEvent.FAILED,
                TestLogEvent.SKIPPED,
                TestLogEvent.STANDARD_OUT,
                TestLogEvent.STANDARD_ERROR
            )
            exceptionFormat = TestExceptionFormat.FULL
        }
    }

    // lists the public API of the package in api/pending, for scripts/check-api.mts
    plugins.withId("me.tylerbwong.gradle.metalava") {
        val artifact = if (name == "android") "alphaTab" else "alphaTab-$name"
        extensions.configure<MetalavaExtension> {
            version = rootProject.libs.versions.metalava
            filename = "../../../../api/pending/kotlin/$artifact.api"
            // scripts/check-api.mts compares the files, not the check of the plugin
            enforceCheck = false
            arguments = listOf(
                "--format=6.0:kotlin-name-type-order=yes",
                "--ignore-comments",
                // IoError: the generated files are not in the folders of their packages
                // InvalidSyntax: brackets in our doc comments that are no links
                "--hide", "IoError,InvalidSyntax"
            )
        }
        tasks.named { it.startsWith("metalavaGenerateSignature") }.configureEach {
            doLast {
                // the line of a property also stands for its getter; its setter shows that it is a var
                val getter = Regex("""@InaccessibleFromKotlin .*\b(get|is)\w*\(\):""")
                val marker = Regex(""",? ?kotlin\.jvm\.internal\.markers\.KMappedMarker""")
                val file = outputs.files.singleFile
                file.writeText(
                    file.readLines()
                        .filter { it.isNotEmpty() && !it.startsWith("//") && !getter.containsMatchIn(it) }
                        .joinToString("") { it.replace("@InaccessibleFromKotlin ", "").replace(marker, "") + "\n" }
                )
            }
        }
    }

    plugins.withId("com.vanniktech.maven.publish") {
        // Maven Central requires a Javadoc jar; IDEs show the KDoc of the sources jar, so it holds only a pointer
        tasks.withType<com.vanniktech.maven.publish.tasks.JavadocJar>().configureEach {
            from(rootProject.file("javadoc/README.md"))
        }

        extensions.configure<PublishingExtension> {
            repositories {
                maven {
                    name = "DistPath"
                    url = rootProject.projectDir.resolve("dist").toURI()
                }
            }
        }

        extensions.configure<MavenPublishBaseExtension> {
            publishToMavenCentral(automaticRelease = true)
            signAllPublications()

            val inMemoryKeyFile = findProperty("signingInMemoryKeyFile")?.toString()
            if (inMemoryKeyFile != null) {
                val inMemoryKeyId = findProperty("signingInMemoryKeyId")?.toString()
                val inMemoryKeyPassword =
                    findProperty("signingInMemoryKeyPassword")?.toString().orEmpty()
                val signing = extensions.getByType(SigningExtension::class.java)
                val inMemoryKey = File(inMemoryKeyFile).readText()
                signing.useInMemoryPgpKeys(inMemoryKeyId, inMemoryKey, inMemoryKeyPassword)
            }

            pom {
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
    }
}
