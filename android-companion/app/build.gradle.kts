plugins { id("com.android.application") version "9.4.1" }
val companionStyles by tasks.registering(Sync::class) {
    from("../../preview-motion") { include("tokens.css") }
    from("../../next") { include("corners.css", "aurora.css", "device.css") }
    from("../../next/node_modules/@supabase/supabase-js/dist/umd") { include("supabase.js") }
    val source = layout.projectDirectory.file("../../assets/css/home-alt.css")
    inputs.file(source)
    into(layout.buildDirectory.dir("generated/companionStyles"))
    doLast {
        val faces = Regex("""@font-face\s*\{[^}]+}""").findAll(source.asFile.readText())
            .map { it.value }.filter { "Space Grotesk" in it || "Instrument Serif" in it }.toList()
        check(faces.size == 2)
        destinationDir.resolve("fonts.css").writeText(faces.joinToString("\n"))
    }
}
android {
 namespace="app.nkdb.companion"
 compileSdk=36
 defaultConfig {
   applicationId="app.nkdb.companion"
   manifestPlaceholders["companionLabel"]="NKDB Companion"
   minSdk=28
   targetSdk=36
   versionCode=1
   versionName="0.1"
 }
 // Explicitly opt in for local WebRTC fixtures. Never share production storage or OAuth callbacks.
 if(providers.gradleProperty("nkdbFixture").orNull=="true"){
   buildTypes.getByName("debug"){
     applicationIdSuffix=".fixture"
     versionNameSuffix="-fixture"
     manifestPlaceholders["companionLabel"]="NKDB Test"
   }
 }
 sourceSets["main"].assets.srcDirs("../../next/device-sync", "build/generated/companionStyles")
}

tasks.named("preBuild") { dependsOn(companionStyles) }
dependencies { testImplementation("junit:junit:4.13.2") }
