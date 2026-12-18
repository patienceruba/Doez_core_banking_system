# ProGuard rules for Retrofit, Gson and OkHttp
-keepattributes Signature
-keepattributes *Annotation*
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
-keep class com.doez.momo.data.model.** { *; }

