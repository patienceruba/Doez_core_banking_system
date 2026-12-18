package com.doez.momo.ui

import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.doez.momo.data.api.ApiClient
import com.doez.momo.data.model.*
import com.doez.momo.data.session.SessionManager
import kotlinx.coroutines.launch
import java.math.BigDecimal

class MainViewModel : ViewModel() {

    private val api = ApiClient.getService()

    private val _clientProfile = MutableLiveData<ClientLoginResponse?>()
    val clientProfile: LiveData<ClientLoginResponse?> = _clientProfile

    private val _transactions = MutableLiveData<List<MoMoTransaction>>()
    val transactions: LiveData<List<MoMoTransaction>> = _transactions

    private val _balance = MutableLiveData<MoMoBalance?>()
    val balance: LiveData<MoMoBalance?> = _balance

    private val _health = MutableLiveData<HealthResponse?>()
    val health: LiveData<HealthResponse?> = _health

    private val _isLoading = MutableLiveData<Boolean>()
    val isLoading: LiveData<Boolean> = _isLoading

    private val _operationResult = MutableLiveData<Result<MoMoTransaction>>()
    val operationResult: LiveData<Result<MoMoTransaction>> = _operationResult

    fun refreshDashboard() {
        viewModelScope.launch {
            _isLoading.value = true
            try {
                // Fetch real CBS Client Profile & Balances
                val phone = SessionManager.getClientPhone()
                if (phone.isNotEmpty()) {
                    val profileRes = ApiClient.getService().getClientProfile(phone)
                    if (profileRes.isSuccessful && profileRes.body() != null) {
                        val prof = profileRes.body()!!
                        SessionManager.saveSession(prof)
                        _clientProfile.value = prof
                    }
                }

                // Fetch Health
                val healthRes = ApiClient.getService().checkHealth()
                if (healthRes.isSuccessful) {
                    _health.value = healthRes.body()
                }

                // Fetch Balance
                val balanceRes = ApiClient.getService().getBalance()
                if (balanceRes.isSuccessful) {
                    _balance.value = balanceRes.body()
                }

                // Fetch Real CBS Transactions specifically for this client's account
                val accountNo = SessionManager.getAccountNumber()
                if (accountNo.isNotEmpty()) {
                    val txRes = ApiClient.getService().getClientAccountTransactions(accountNo, limit = 50)
                    if (txRes.isSuccessful && txRes.body() != null) {
                        _transactions.value = txRes.body()!!
                    } else {
                        _transactions.value = emptyList()
                    }
                } else {
                    _transactions.value = emptyList()
                }
            } catch (e: Exception) {
                // Handle offline / connection error
            } finally {
                _isLoading.value = false
            }
        }
    }

    private fun extractErrorMessage(response: retrofit2.Response<*>, fallback: String): String {
        return try {
            val errorStr = response.errorBody()?.string()
            if (!errorStr.isNullOrBlank()) {
                val json = org.json.JSONObject(errorStr)
                if (json.has("detail")) {
                    json.getString("detail")
                } else {
                    errorStr
                }
            } else {
                fallback
            }
        } catch (_: Exception) {
            fallback
        }
    }

    fun submitPush(amount: BigDecimal, phone: String, cbsAccount: String?, memo: String?) {
        viewModelScope.launch {
            _isLoading.value = true
            try {
                val req = MoMoPushRequest(
                    amount = amount,
                    phoneNumber = phone,
                    cbsAccountNumber = cbsAccount?.ifBlank { null },
                    payerMessage = memo ?: "CBS MoMo Deposit",
                    payeeNote = "Deposit"
                )
                val res = ApiClient.getService().executePush(req)
                if (res.isSuccessful && res.body() != null) {
                    _operationResult.value = Result.success(res.body()!!)
                    refreshDashboard()
                } else {
                    val errMsg = extractErrorMessage(res, "MTN MoMo push failed: ${res.code()} ${res.message()}")
                    _operationResult.value = Result.failure(Exception(errMsg))
                }
            } catch (e: Exception) {
                _operationResult.value = Result.failure(e)
            } finally {
                _isLoading.value = false
            }
        }
    }

    fun submitPull(amount: BigDecimal, phone: String, cbsAccount: String?, memo: String?) {
        viewModelScope.launch {
            _isLoading.value = true
            try {
                val req = MoMoPullRequest(
                    amount = amount,
                    phoneNumber = phone,
                    cbsAccountNumber = cbsAccount?.ifBlank { null },
                    payeeNote = memo ?: "Disbursement"
                )
                val res = ApiClient.getService().executePull(req)
                if (res.isSuccessful && res.body() != null) {
                    _operationResult.value = Result.success(res.body()!!)
                    refreshDashboard()
                } else {
                    val errMsg = extractErrorMessage(res, "MTN MoMo disbursement failed: ${res.code()} ${res.message()}")
                    _operationResult.value = Result.failure(Exception(errMsg))
                }
            } catch (e: Exception) {
                _operationResult.value = Result.failure(e)
            } finally {
                _isLoading.value = false
            }
        }
    }

    fun testConnection(onResult: (Boolean, String) -> Unit) {
        viewModelScope.launch {
            try {
                ApiClient.invalidate()
                val res = ApiClient.getService().checkHealth()
                if (res.isSuccessful && res.body() != null) {
                    val h = res.body()!!
                    val msg = "Connected! Service: ${h.service}, DB: ${h.database} (Connected: ${h.databaseConnected})"
                    onResult(true, msg)
                } else {
                    onResult(false, "Server responded with HTTP ${res.code()}")
                }
            } catch (e: Exception) {
                onResult(false, "Connection error: ${e.message}")
            }
        }
    }

    fun changePin(oldPin: String, newPin: String, onResult: (Boolean, String) -> Unit) {
        viewModelScope.launch {
            try {
                val req = ClientChangePinRequest(
                    identifier = SessionManager.getAccountNumber(),
                    oldPin = oldPin,
                    newPin = newPin
                )
                val res = ApiClient.getService().changeClientPin(req)
                if (res.isSuccessful && res.body()?.success == true) {
                    onResult(true, res.body()?.message ?: "PIN changed successfully")
                } else {
                    val errMsg = extractErrorMessage(res, "Failed to change PIN")
                    onResult(false, errMsg)
                }
            } catch (e: Exception) {
                onResult(false, "Connection error: ${e.localizedMessage}")
            }
        }
    }
}

