package com.doez.momo.data.api

import com.doez.momo.data.model.*
import retrofit2.Response
import retrofit2.http.*

interface MoMoApiService {

    @GET("/health")
    suspend fun checkHealth(): Response<HealthResponse>

    @POST("/api/v1/client/login")
    suspend fun loginClient(@Body request: ClientLoginRequest): Response<ClientLoginResponse>

    @POST("/api/v1/client/otp/send")
    suspend fun sendOtp(@Body request: ClientOtpRequest): Response<ClientOtpResponse>

    @POST("/api/v1/client/otp/verify")
    suspend fun verifyOtp(@Body request: ClientOtpVerifyRequest): Response<ClientLoginResponse>

    @POST("/api/v1/client/update-phone")
    suspend fun updateClientPhone(@Body request: ClientUpdatePhoneRequest): Response<ClientUpdatePhoneResponse>

    @POST("/api/v1/client/change-pin")
    suspend fun changeClientPin(@Body request: ClientChangePinRequest): Response<ClientChangePinResponse>

    @GET("/api/v1/client/profile/{phone}")
    suspend fun getClientProfile(@Path("phone") phone: String): Response<ClientLoginResponse>

    @GET("/api/v1/client/transactions/{account_number}")
    suspend fun getClientAccountTransactions(
        @Path("account_number") accountNumber: String,
        @Query("limit") limit: Int = 50
    ): Response<List<MoMoTransaction>>

    @POST("/api/v1/momo/push")
    suspend fun executePush(@Body request: MoMoPushRequest): Response<MoMoTransaction>

    @POST("/api/v1/momo/pull")
    suspend fun executePull(@Body request: MoMoPullRequest): Response<MoMoTransaction>

    @GET("/api/v1/momo/transactions")
    suspend fun getTransactions(
        @Query("skip") skip: Int = 0,
        @Query("limit") limit: Int = 50,
        @Query("phone") phone: String? = null,
        @Query("direction") direction: String? = null,
        @Query("status") status: String? = null
    ): Response<List<MoMoTransaction>>

    @GET("/api/v1/momo/transactions/{ref_id}")
    suspend fun getTransactionStatus(@Path("ref_id") referenceId: String): Response<MoMoTransaction>

    @GET("/api/v1/momo/balance")
    suspend fun getBalance(): Response<MoMoBalance>
}

