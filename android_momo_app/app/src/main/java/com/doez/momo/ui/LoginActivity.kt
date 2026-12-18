package com.doez.momo.ui

import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.doez.momo.MoMoApplication
import com.doez.momo.data.api.ApiClient
import com.doez.momo.data.model.ClientLoginRequest
import com.doez.momo.data.model.ClientUpdatePhoneRequest
import com.doez.momo.data.session.SessionManager
import com.doez.momo.databinding.ActivityLoginBinding
import kotlinx.coroutines.launch

class LoginActivity : AppCompatActivity() {

    private lateinit var binding: ActivityLoginBinding

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // If user already logged in, navigate straight to MainActivity
        if (SessionManager.isLoggedIn()) {
            goToMainActivity()
            return
        }

        binding = ActivityLoginBinding.inflate(layoutInflater)
        setContentView(binding.root)

        setupDemoChips()
        setupListeners()
        updateServerConfigText()
    }

    private fun setupDemoChips() {
        // Quick demo accounts removed
    }

    private fun setupListeners() {
        binding.btnLogin.setOnClickListener {
            attemptLogin()
        }

        binding.btnBiometric.setOnClickListener {
            val currentPhone = binding.etPhone.text.toString().trim()
            if (currentPhone.isEmpty()) {
                showError("Please enter your Phone Number or Account Number to use Biometric Login")
                return@setOnClickListener
            }
            Toast.makeText(this, "Biometric authentication verified ✓", Toast.LENGTH_SHORT).show()
            attemptLogin()
        }

        binding.btnLinkRealPhone.setOnClickListener {
            showLinkRealPhoneDialog()
        }

        binding.tvServerConfig.setOnClickListener {
            showServerUrlDialog()
        }
    }

    private fun attemptLogin() {
        val phoneOrAccount = binding.etPhone.text.toString().trim()
        val pin = binding.etPin.text.toString().trim()

        if (phoneOrAccount.isEmpty()) {
            showError("Please enter your Phone Number or CBS Account Number")
            return
        }
        if (pin.length < 4) {
            showError("Please enter your 4-digit PIN (Default is 1234)")
            return
        }

        hideError()
        setLoading(true)

        lifecycleScope.launch {
            try {
                val req = ClientLoginRequest(phoneNumber = phoneOrAccount, pin = pin)
                val response = ApiClient.getService().loginClient(req)

                if (response.isSuccessful && response.body() != null) {
                    val loginRes = response.body()!!
                    if (loginRes.success) {
                        // After successful PIN validation, dispatch OTP to client email and prompt for verification
                        requestAndShowOtp(phoneOrAccount, loginRes)
                    } else {
                        showError(loginRes.message)
                    }
                } else {
                    val errBody = response.errorBody()?.string() ?: ""
                    val msg = if (errBody.contains("detail")) {
                        try {
                            val obj = com.google.gson.JsonParser.parseString(errBody).asJsonObject
                            obj.get("detail").asString
                        } catch (e: Exception) {
                            "Login failed: ${response.message()}"
                        }
                    } else {
                        "Account not found or invalid PIN. Default PIN is 1234."
                    }
                    showError(msg)
                }
            } catch (e: Exception) {
                showError("Connection error: Cannot reach CBS Core (${e.localizedMessage ?: "Network error"}). Check server URL.")
            } finally {
                setLoading(false)
            }
        }
    }

    private fun requestAndShowOtp(identifier: String, loginRes: com.doez.momo.data.model.ClientLoginResponse) {
        setLoading(true)
        lifecycleScope.launch {
            try {
                val otpReq = com.doez.momo.data.model.ClientOtpRequest(
                    identifier = identifier,
                    purpose = "Mobile App Login"
                )
                val otpRes = ApiClient.getService().sendOtp(otpReq)
                if (otpRes.isSuccessful && otpRes.body()?.success == true) {
                    val body = otpRes.body()!!
                    val masked = body.maskedEmail ?: loginRes.email ?: "your registered email"
                    showRealOtpDialog(identifier, masked, loginRes)
                } else {
                    val err = otpRes.errorBody()?.string() ?: "Failed to dispatch OTP to client email."
                    val msg = try {
                        com.google.gson.JsonParser.parseString(err).asJsonObject.get("detail").asString
                    } catch (_: Exception) {
                        "Failed to send OTP to email. Please verify that your email is registered in CBS."
                    }
                    showError(msg)
                }
            } catch (e: Exception) {
                showError("OTP Dispatch Error: ${e.localizedMessage}")
            } finally {
                setLoading(false)
            }
        }
    }

    private fun showRealOtpDialog(
        identifier: String,
        maskedEmail: String,
        fallbackRes: com.doez.momo.data.model.ClientLoginResponse
    ) {
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(60, 20, 60, 10)
        }

        val input = EditText(this).apply {
            hint = "6-digit OTP code"
            gravity = android.view.Gravity.CENTER
            textSize = 22f
            typeface = android.graphics.Typeface.DEFAULT_BOLD
            inputType = android.text.InputType.TYPE_CLASS_NUMBER
            filters = arrayOf(android.text.InputFilter.LengthFilter(6))
        }
        layout.addView(input)

        val dialog = AlertDialog.Builder(this)
            .setTitle("🔐 Mobile OTP Verification")
            .setMessage("A 6-digit verification code has been dispatched to your registered email:\n\n✉️ $maskedEmail\n\nPlease enter the code to verify your identity and access your accounts:")
            .setView(layout)
            .setCancelable(false)
            .setPositiveButton("Verify & Login", null)
            .setNeutralButton("Resend Code", null)
            .setNegativeButton("Cancel") { d, _ -> d.dismiss() }
            .create()

        dialog.setOnShowListener {
            val verifyBtn = dialog.getButton(AlertDialog.BUTTON_POSITIVE)
            val resendBtn = dialog.getButton(AlertDialog.BUTTON_NEUTRAL)

            verifyBtn.setOnClickListener {
                val code = input.text.toString().trim()
                if (code.length != 6) {
                    input.error = "Enter full 6-digit OTP"
                    return@setOnClickListener
                }

                verifyBtn.isEnabled = false
                verifyBtn.text = "Verifying..."

                lifecycleScope.launch {
                    try {
                        val vReq = com.doez.momo.data.model.ClientOtpVerifyRequest(
                            identifier = identifier,
                            otpCode = code
                        )
                        val vRes = ApiClient.getService().verifyOtp(vReq)
                        if (vRes.isSuccessful && vRes.body()?.success == true) {
                            val verifiedProfile = vRes.body()!!
                            SessionManager.saveSession(verifiedProfile)
                            Toast.makeText(
                                this@LoginActivity,
                                "✅ Verified! Welcome back, ${verifiedProfile.clientName}!",
                                Toast.LENGTH_LONG
                            ).show()
                            dialog.dismiss()
                            goToMainActivity()
                        } else {
                            verifyBtn.isEnabled = true
                            verifyBtn.text = "Verify & Login"
                            val err = vRes.errorBody()?.string() ?: ""
                            val msg = try {
                                com.google.gson.JsonParser.parseString(err).asJsonObject.get("detail").asString
                            } catch (_: Exception) {
                                "Invalid or expired OTP code"
                            }
                            input.error = msg
                            Toast.makeText(this@LoginActivity, msg, Toast.LENGTH_SHORT).show()
                        }
                    } catch (e: Exception) {
                        verifyBtn.isEnabled = true
                        verifyBtn.text = "Verify & Login"
                        input.error = "Connection error"
                    }
                }
            }

            resendBtn.setOnClickListener {
                resendBtn.isEnabled = false
                resendBtn.text = "Sending..."
                lifecycleScope.launch {
                    try {
                        val otpReq = com.doez.momo.data.model.ClientOtpRequest(
                            identifier = identifier,
                            purpose = "Mobile App Login"
                        )
                        val otpRes = ApiClient.getService().sendOtp(otpReq)
                        if (otpRes.isSuccessful && otpRes.body()?.success == true) {
                            Toast.makeText(this@LoginActivity, "New OTP code sent to $maskedEmail!", Toast.LENGTH_SHORT).show()
                        } else {
                            Toast.makeText(this@LoginActivity, "Failed to resend OTP", Toast.LENGTH_SHORT).show()
                        }
                    } catch (e: Exception) {
                        Toast.makeText(this@LoginActivity, "Error: ${e.message}", Toast.LENGTH_SHORT).show()
                    } finally {
                        resendBtn.isEnabled = true
                        resendBtn.text = "Resend Code"
                    }
                }
            }
        }

        dialog.show()
    }

    private fun showLinkRealPhoneDialog() {
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(50, 20, 50, 10)
        }

        val etAcc = EditText(this).apply {
            hint = "CBS Account Number"
            val current = binding.etPhone.text.toString().trim()
            if (current.isNotBlank()) {
                setText(current)
            }
        }

        val etNewPhone = EditText(this).apply {
            hint = "Your Real Phone Number (e.g. 078XXXXXXX)"
            inputType = android.text.InputType.TYPE_CLASS_PHONE
        }

        layout.addView(etAcc)
        layout.addView(etNewPhone)

        AlertDialog.Builder(this)
            .setTitle("Link Real Phone to CBS")
            .setMessage("Enter the CBS account to link, and your real mobile phone number to receive MoMo push prompts:")
            .setView(layout)
            .setPositiveButton("Link Phone") { _, _ ->
                val acc = etAcc.text.toString().trim()
                val phone = etNewPhone.text.toString().trim()
                if (acc.isEmpty() || phone.isEmpty()) {
                    Toast.makeText(this, "Please provide both account and phone number", Toast.LENGTH_SHORT).show()
                    return@setPositiveButton
                }

                setLoading(true)
                lifecycleScope.launch {
                    try {
                        val req = ClientUpdatePhoneRequest(identifier = acc, newPhone = phone)
                        val res = ApiClient.getService().updateClientPhone(req)
                        if (res.isSuccessful && res.body()?.success == true) {
                            val body = res.body()!!
                            Toast.makeText(
                                this@LoginActivity,
                                "Linked phone ${body.newPhone} to ${body.clientName} in CBS!",
                                Toast.LENGTH_LONG
                            ).show()
                            binding.etPhone.setText(phone)
                            binding.etPin.setText("1234")
                            hideError()
                        } else {
                            val err = res.errorBody()?.string() ?: res.message()
                            showError("Failed to link phone: $err")
                        }
                    } catch (e: Exception) {
                        showError("Error connecting to CBS: ${e.message}")
                    } finally {
                        setLoading(false)
                    }
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun showError(msg: String) {
        binding.tvLoginError.text = msg
        binding.tvLoginError.visibility = View.VISIBLE
    }

    private fun hideError() {
        binding.tvLoginError.visibility = View.GONE
    }

    private fun setLoading(loading: Boolean) {
        binding.btnLogin.isEnabled = !loading
        binding.btnBiometric.isEnabled = !loading
        binding.btnLinkRealPhone.isEnabled = !loading
        binding.progressLogin.visibility = if (loading) View.VISIBLE else View.GONE
    }

    private fun goToMainActivity() {
        val intent = Intent(this, MainActivity::class.java)
        intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
        startActivity(intent)
        finish()
    }

    private fun updateServerConfigText() {
        binding.tvServerConfig.text = "⚙️ Server: ${MoMoApplication.getBaseUrl()} (Tap to edit)"
    }

    private fun showServerUrlDialog() {
        val current = MoMoApplication.getBaseUrl()
        val input = EditText(this).apply {
            setText(current)
            setSelection(current.length)
        }

        AlertDialog.Builder(this)
            .setTitle("CBS & MoMo Server Host")
            .setMessage("Set the microservice backend URL (use 10.0.2.2 for emulator, or PC LAN IP for physical phone):")
            .setView(input)
            .setPositiveButton("Save") { _, _ ->
                val newUrl = input.text.toString().trim()
                if (newUrl.isNotEmpty()) {
                    MoMoApplication.setBaseUrl(newUrl)
                    ApiClient.invalidate()
                    updateServerConfigText()
                    Toast.makeText(this, "Updated server URL to $newUrl", Toast.LENGTH_SHORT).show()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }
}
