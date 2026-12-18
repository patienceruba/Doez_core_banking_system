package com.doez.momo.data.session

import android.content.Context
import android.content.SharedPreferences
import com.doez.momo.MoMoApplication
import com.doez.momo.data.model.ClientAccountSummary
import com.doez.momo.data.model.ClientLoginResponse
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import java.math.BigDecimal

object SessionManager {

    private const val PREF_NAME = "doez_cbs_client_session"
    private const val KEY_IS_LOGGED_IN = "is_logged_in"
    private const val KEY_TOKEN = "session_token"
    private const val KEY_CLIENT_ID = "client_id"
    private const val KEY_CLIENT_NAME = "client_name"
    private const val KEY_PHONE = "client_phone"
    private const val KEY_EMAIL = "client_email"
    private const val KEY_PHOTO_URL = "client_photo_url"
    private const val KEY_NATIONAL_ID = "national_identity"
    private const val KEY_ACCOUNT_NUMBER = "account_number"
    private const val KEY_PRODUCT_NAME = "product_name"
    private const val KEY_AVAILABLE_BALANCE = "available_balance"
    private const val KEY_LEDGER_BALANCE = "ledger_balance"
    private const val KEY_CURRENCY = "currency"
    private const val KEY_ACCOUNTS_JSON = "accounts_json"

    private val gson = Gson()

    private val prefs: SharedPreferences by lazy {
        MoMoApplication.instance.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
    }

    fun isLoggedIn(): Boolean {
        return prefs.getBoolean(KEY_IS_LOGGED_IN, false) && getAccountNumber().isNotEmpty()
    }

    fun saveSession(res: ClientLoginResponse) {
        val editor = prefs.edit()
        editor.putBoolean(KEY_IS_LOGGED_IN, true)
        editor.putString(KEY_TOKEN, res.token ?: "")
        editor.putString(KEY_CLIENT_ID, res.clientId ?: "")
        editor.putString(KEY_CLIENT_NAME, res.clientName ?: "Valued Customer")
        editor.putString(KEY_PHONE, res.phoneNumber ?: "")
        editor.putString(KEY_EMAIL, res.email ?: "")
        editor.putString(KEY_PHOTO_URL, res.photoUrl ?: "")
        editor.putString(KEY_NATIONAL_ID, res.nationalIdentity ?: "")

        // Explicitly prioritize the Current Account (account number ending with 00)
        val primary = res.accounts.firstOrNull { it.accountNumber.endsWith("00") }
            ?: res.primaryAccount
            ?: res.accounts.firstOrNull()

        if (primary != null) {
            editor.putString(KEY_ACCOUNT_NUMBER, primary.accountNumber)
            editor.putString(KEY_PRODUCT_NAME, primary.productName)
            editor.putString(KEY_AVAILABLE_BALANCE, primary.availableBalance.toPlainString())
            editor.putString(KEY_LEDGER_BALANCE, primary.ledgerBalance.toPlainString())
            editor.putString(KEY_CURRENCY, primary.currency)
        }

        editor.putString(KEY_ACCOUNTS_JSON, gson.toJson(res.accounts))
        editor.apply()
    }

    fun updateAccountDetails(primary: ClientAccountSummary) {
        prefs.edit()
            .putString(KEY_ACCOUNT_NUMBER, primary.accountNumber)
            .putString(KEY_PRODUCT_NAME, primary.productName)
            .putString(KEY_AVAILABLE_BALANCE, primary.availableBalance.toPlainString())
            .putString(KEY_LEDGER_BALANCE, primary.ledgerBalance.toPlainString())
            .putString(KEY_CURRENCY, primary.currency)
            .apply()
    }

    fun getClientName(): String = prefs.getString(KEY_CLIENT_NAME, "") ?: ""
    fun getClientPhone(): String = prefs.getString(KEY_PHONE, "") ?: ""
    fun getClientEmail(): String = prefs.getString(KEY_EMAIL, "") ?: ""
    fun getClientPhotoUrl(): String = prefs.getString(KEY_PHOTO_URL, "") ?: ""
    fun getNationalId(): String = prefs.getString(KEY_NATIONAL_ID, "") ?: ""
    fun getClientId(): String = prefs.getString(KEY_CLIENT_ID, "") ?: ""
    fun getAccountNumber(): String = prefs.getString(KEY_ACCOUNT_NUMBER, "") ?: ""
    fun getProductName(): String = prefs.getString(KEY_PRODUCT_NAME, "Current Account") ?: "Current Account"
    fun getCurrency(): String = prefs.getString(KEY_CURRENCY, "RWF") ?: "RWF"
    fun getToken(): String = prefs.getString(KEY_TOKEN, "") ?: ""

    fun getAvailableBalance(): BigDecimal {
        val str = prefs.getString(KEY_AVAILABLE_BALANCE, "0.00") ?: "0.00"
        return str.toBigDecimalOrNull() ?: BigDecimal.ZERO
    }

    fun getLedgerBalance(): BigDecimal {
        val str = prefs.getString(KEY_LEDGER_BALANCE, "0.00") ?: "0.00"
        return str.toBigDecimalOrNull() ?: BigDecimal.ZERO
    }

    fun getAccounts(): List<ClientAccountSummary> {
        val json = prefs.getString(KEY_ACCOUNTS_JSON, null) ?: return emptyList()
        return try {
            val type = object : TypeToken<List<ClientAccountSummary>>() {}.type
            gson.fromJson(json, type) ?: emptyList()
        } catch (e: Exception) {
            emptyList()
        }
    }

    fun isBalanceHidden(): Boolean {
        return prefs.getBoolean("is_balance_hidden", false)
    }

    fun setBalanceHidden(hidden: Boolean) {
        prefs.edit().putBoolean("is_balance_hidden", hidden).apply()
    }

    fun clearSession() {
        prefs.edit().clear().apply()
    }
}

