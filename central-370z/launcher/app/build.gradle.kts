plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "app.central370z"
    compileSdk = 34

    defaultConfig {
        applicationId = "app.central370z"
        minSdk = 23            // cobre a central mesmo que o Android real seja mais antigo que o informado
        targetSdk = 34
        versionCode = 1
        versionName = "0.1"
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.getByName("debug")   // uso pessoal, instalado por fora da loja
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    sourceSets["main"].java.srcDir("src/main/kotlin")
    lint { abortOnError = false }
}
// Sem bibliotecas além da biblioteca padrão do Kotlin: app pequeno e leve para a central.
