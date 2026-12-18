package com.doez.momo.data.model

import com.google.gson.annotations.SerializedName
import java.math.BigDecimal

data class MoMoPushRequest(
    @SerializedName("amount") val amount: BigDecimal,
    @SerializedName("phone_number") val phoneNumber: String,
    @SerializedName("cbs_account_number") val cbsAccountNumber: String? = null,
    @SerializedName("payer_message") val payerMessage: String? = "CBS MoMo Deposit",
    @SerializedName("payee_note") val payeeNote: String? = "Push Deposit"
)

data class MoMoPullRequest(
    @SerializedName("amount") val amount: BigDecimal,
    @SerializedName("phone_number") val phoneNumber: String,
    @SerializedName("cbs_account_number") val cbsAccountNumber: String? = null,
    @SerializedName("payee_note") val payeeNote: String? = "Disbursement"
)

data class MoMoTransaction(
    @SerializedName("id") val id: String,
    @SerializedName("reference_id") val referenceId: String,
    @SerializedName("external_id") val externalId: String?,
    @SerializedName("financial_transaction_id") val financialTransactionId: String?,
    @SerializedName("direction") val direction: String, // PUSH or PULL
    @SerializedName("amount") val amount: BigDecimal,
    @SerializedName("currency") val currency: String,
    @SerializedName("phone_number") val phoneNumber: String,
    @SerializedName("cbs_account_number") val cbsAccountNumber: String?,
    @SerializedName("cbs_synced") val cbsSynced: Boolean = false,
    @SerializedName("sync_status") val syncStatus: String? = null,
    @SerializedName("payer_message") val payerMessage: String?,
    @SerializedName("payee_note") val payeeNote: String?,
    @SerializedName("status") val status: String, // PENDING, SUCCESSFUL, FAILED
    @SerializedName("failure_reason") val failureReason: String?,
    @SerializedName("created_at") val createdAt: String,
    @SerializedName("updated_at") val updatedAt: String
)

data class MoMoBalance(
    @SerializedName("available_balance") val availableBalance: BigDecimal,
    @SerializedName("currency") val currency: String,
    @SerializedName("wallet_count") val walletCount: Int,
    @SerializedName("service_status") val serviceStatus: String
)

data class HealthResponse(
    @SerializedName("status") val status: String,
    @SerializedName("service") val service: String,
    @SerializedName("database") val database: String,
    @SerializedName("database_connected") val databaseConnected: Boolean,
    @SerializedName("cbs_connected") val cbsConnected: Boolean = true,
    @SerializedName("cbs_status") val cbsStatus: String? = "ONLINE",
    @SerializedName("queued_cbs_syncs") val queuedCbsSyncs: Int = 0,
    @SerializedName("momo_target") val momoTarget: String,
    @SerializedName("momo_api_configured") val momoApiConfigured: Boolean
)

data class ClientAccountSummary(
    @SerializedName("account_id") val accountId: String,
    @SerializedName("account_number") val accountNumber: String,
    @SerializedName("product_name") val productName: String,
    @SerializedName("available_balance") val availableBalance: BigDecimal,
    @SerializedName("ledger_balance") val ledgerBalance: BigDecimal,
    @SerializedName("currency") val currency: String = "RWF",
    @SerializedName("status") val status: String = "ACTIVE"
)

data class ClientLoginRequest(
    @SerializedName("phone_number") val phoneNumber: String,
    @SerializedName("pin") val pin: String
)

data class ClientUpdatePhoneRequest(
    @SerializedName("identifier") val identifier: String,
    @SerializedName("new_phone") val newPhone: String
)

data class ClientUpdatePhoneResponse(
    @SerializedName("success") val success: Boolean,
    @SerializedName("client_name") val clientName: String?,
    @SerializedName("old_phone") val oldPhone: String?,
    @SerializedName("new_phone") val newPhone: String?,
    @SerializedName("message") val message: String?
)

data class ClientOtpRequest(
    @SerializedName("identifier") val identifier: String,
    @SerializedName("purpose") val purpose: String? = "Mobile App Login"
)

data class ClientOtpResponse(
    @SerializedName("success") val success: Boolean,
    @SerializedName("message") val message: String,
    @SerializedName("masked_email") val maskedEmail: String?,
    @SerializedName("expires_in_seconds") val expiresInSeconds: Int? = 300
)

data class ClientOtpVerifyRequest(
    @SerializedName("identifier") val identifier: String,
    @SerializedName("otp_code") val otpCode: String
)

data class ClientChangePinRequest(
    @SerializedName("identifier") val identifier: String,
    @SerializedName("old_pin") val oldPin: String,
    @SerializedName("new_pin") val newPin: String
)

data class ClientChangePinResponse(
    @SerializedName("success") val success: Boolean,
    @SerializedName("message") val message: String
)

data class ClientLoginResponse(
    @SerializedName("success") val success: Boolean,
    @SerializedName("message") val message: String,
    @SerializedName("token") val token: String?,
    @SerializedName("client_id") val clientId: String?,
    @SerializedName("client_name") val clientName: String?,
    @SerializedName("phone_number") val phoneNumber: String?,
    @SerializedName("email") val email: String? = null,
    @SerializedName("photo_url") val photoUrl: String? = null,
    @SerializedName("national_identity") val nationalIdentity: String?,
    @SerializedName("primary_account") val primaryAccount: ClientAccountSummary?,
    @SerializedName("accounts") val accounts: List<ClientAccountSummary> = emptyList()
)


