plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val ks = System.getenv("SNAX_KEYSTORE")

android {
    namespace = "bg.snaxlab.reader"
    compileSdk = 35

    defaultConfig {
        applicationId = "bg.snaxlab.reader"
        minSdk = 26
        targetSdk = 35
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("VERSION_NAME") ?: "1.0.0"
        buildConfigField("String", "DEFAULT_SERVER", "\"https://snaxlab.bg\"")
    }

    signingConfigs {
        if (ks != null) {
            create("release") {
                storeFile = file(ks)
                storePassword = System.getenv("SNAX_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("SNAX_KEY_ALIAS") ?: "snaxreader"
                keyPassword = System.getenv("SNAX_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = if (ks != null) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
