package com.doez.momo.data.util

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import android.view.View
import android.widget.ImageView
import com.doez.momo.data.api.ApiClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

object ImageLoader {

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .build()

    // In-memory LRU cache for up to 30 images
    private val memoryCache = LruCache<String, Bitmap>(30)

    fun loadClientPhoto(
        coroutineScope: CoroutineScope,
        photoPathOrUrl: String?,
        imageView: ImageView,
        fallbackView: View? = null
    ) {
        if (photoPathOrUrl.isNullOrBlank()) {
            imageView.visibility = View.GONE
            fallbackView?.visibility = View.VISIBLE
            return
        }

        val fullUrl = if (photoPathOrUrl.startsWith("http://") || photoPathOrUrl.startsWith("https://")) {
            photoPathOrUrl
        } else {
            val base = com.doez.momo.MoMoApplication.getBaseUrl().trimEnd('/')
            val rel = photoPathOrUrl.trimStart('/')
            "$base/$rel"
        }

        // Check memory cache first
        val cached = memoryCache.get(fullUrl)
        if (cached != null) {
            imageView.setImageBitmap(cached)
            imageView.visibility = View.VISIBLE
            fallbackView?.visibility = View.GONE
            return
        }

        coroutineScope.launch(Dispatchers.IO) {
            try {
                val request = Request.Builder().url(fullUrl).build()
                val response = httpClient.newCall(request).execute()
                if (response.isSuccessful && response.body != null) {
                    val bytes = response.body!!.bytes()
                    val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                    if (bitmap != null) {
                        memoryCache.put(fullUrl, bitmap)
                        withContext(Dispatchers.Main) {
                            imageView.setImageBitmap(bitmap)
                            imageView.visibility = View.VISIBLE
                            fallbackView?.visibility = View.GONE
                        }
                        return@launch
                    }
                }
                withContext(Dispatchers.Main) {
                    imageView.visibility = View.GONE
                    fallbackView?.visibility = View.VISIBLE
                }
            } catch (e: Exception) {
                withContext(Dispatchers.Main) {
                    imageView.visibility = View.GONE
                    fallbackView?.visibility = View.VISIBLE
                }
            }
        }
    }
}

