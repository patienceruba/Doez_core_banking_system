package com.doez.momo

import android.app.Application
import android.content.Context
import android.content.SharedPreferences

class MoMoApplication : Application() {

    override fun onCreate() {
        super.onCreate()
        instance = this
        prefs = getSharedPreferences("doez_momo_prefs", Context.MODE_PRIVATE)
    }

    companion object {
        lateinit var instance: MoMoApplication
            private set
        lateinit var prefs: SharedPreferences
            private set

        fun getBaseUrl(): String {
            // Default 10.0.2.2:8001 connects from Android Emulator to the Windows host
            return prefs.getString("server_url", "http://10.0.2.2:8001") ?: "http://10.0.2.2:8001"
        }

        fun setBaseUrl(url: String) {
            prefs.edit().putString("server_url", url.trimEnd('/')).apply()
        }
    }
}

