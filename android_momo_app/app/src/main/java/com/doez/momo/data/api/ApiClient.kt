package com.doez.momo.data.api

import com.doez.momo.MoMoApplication
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.util.concurrent.TimeUnit

object ApiClient {

    private var currentBaseUrl: String = ""
    private var cachedService: MoMoApiService? = null

    fun getService(): MoMoApiService {
        val configuredUrl = MoMoApplication.getBaseUrl().trimEnd('/') + "/"
        if (cachedService != null && currentBaseUrl == configuredUrl) {
            return cachedService!!
        }

        val logging = HttpLoggingInterceptor().apply {
            level = HttpLoggingInterceptor.Level.BODY
        }

        val okHttpClient = OkHttpClient.Builder()
            .addInterceptor(logging)
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .build()

        val retrofit = Retrofit.Builder()
            .baseUrl(configuredUrl)
            .client(okHttpClient)
            .addConverterFactory(GsonConverterFactory.create())
            .build()

        currentBaseUrl = configuredUrl
        cachedService = retrofit.create(MoMoApiService::class.java)
        return cachedService!!
    }

    fun invalidate() {
        cachedService = null
    }
}

