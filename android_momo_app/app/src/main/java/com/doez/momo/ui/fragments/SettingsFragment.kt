package com.doez.momo.ui.fragments

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Toast
import androidx.fragment.app.Fragment
import androidx.fragment.app.activityViewModels
import androidx.lifecycle.lifecycleScope
import com.doez.momo.MoMoApplication
import com.doez.momo.data.session.SessionManager
import com.doez.momo.data.util.ImageLoader
import com.doez.momo.databinding.FragmentSettingsBinding
import com.doez.momo.ui.LoginActivity
import com.doez.momo.ui.MainViewModel

class SettingsFragment : Fragment() {

    private var _binding: FragmentSettingsBinding? = null
    private val binding get() = _binding!!
    private val viewModel: MainViewModel by activityViewModels()

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?
    ): View {
        _binding = FragmentSettingsBinding.inflate(inflater, container, false)
        return binding.root
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)

        // Bind Authenticated Client Information
        bindClientInfo()

        binding.etServerUrl.setText(MoMoApplication.getBaseUrl())

        // Change PIN Button
        binding.btnChangePin.setOnClickListener {
            showChangePinDialog()
        }

        // Sign Out Button
        binding.btnLogout.setOnClickListener {
            SessionManager.clearSession()
            Toast.makeText(requireContext(), "Signed out successfully", Toast.LENGTH_SHORT).show()
            val intent = Intent(requireContext(), LoginActivity::class.java)
            intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
            startActivity(intent)
            requireActivity().finish()
        }

        binding.btnTestConnection.setOnClickListener {
            val url = binding.etServerUrl.text.toString().trim()
            if (url.isNotEmpty()) {
                MoMoApplication.setBaseUrl(url)
            }

            binding.btnTestConnection.isEnabled = false
            binding.tvConnectionStatus.text = "Testing connection..."
            binding.tvConnectionStatus.setTextColor(Color.parseColor("#F59E0B"))

            viewModel.testConnection { success, message ->
                binding.btnTestConnection.isEnabled = true
                binding.tvConnectionStatus.text = message
                if (success) {
                    binding.tvConnectionStatus.setTextColor(Color.parseColor("#10B981"))
                    Toast.makeText(requireContext(), "Connected to MoMo Microservice!", Toast.LENGTH_SHORT).show()
                } else {
                    binding.tvConnectionStatus.setTextColor(Color.parseColor("#EF4444"))
                }
            }
        }

        // Observe health for Architecture Summary
        viewModel.health.observe(viewLifecycleOwner) { health ->
            if (health != null) {
                val dbStatus = if (health.databaseConnected) "Connected to ${health.database}" else "Disconnected"
                val cbsBridge = if (health.cbsConnected) "Active Bridge (${health.cbsStatus})" else "Bridge Offline"
                val syncInfo = if (health.queuedCbsSyncs > 0) " (${health.queuedCbsSyncs} pending syncs)" else " (Synced)"
                
                binding.tvArchitectureSummary.text = """
                    • Service: ${health.service}
                    • Database: $dbStatus
                    • MTN MoMo Target: ${health.momoTarget} (API Configured: ${health.momoApiConfigured})
                    • CBS Core Banking: $cbsBridge$syncInfo
                """.trimIndent()
            }
        }
        
        viewModel.refreshDashboard()
    }

    private fun bindClientInfo() {
        val name = SessionManager.getClientName().ifBlank { "Unknown Client" }
        val phone = SessionManager.getClientPhone()
        val account = SessionManager.getAccountNumber()
        val nid = SessionManager.getNationalId()
        val email = SessionManager.getClientEmail()

        // Initials fallback
        val initials = name.split(" ")
            .filter { it.isNotBlank() }
            .take(2)
            .map { it.first().uppercaseChar() }
            .joinToString("")
            .ifEmpty { "CB" }
        binding.tvSettingsAvatarInitials.text = initials

        // Load Real CBS Client Photo
        val photoUrl = SessionManager.getClientPhotoUrl()
        ImageLoader.loadClientPhoto(
            coroutineScope = lifecycleScope,
            photoPathOrUrl = photoUrl,
            imageView = binding.ivSettingsAvatar,
            fallbackView = binding.tvSettingsAvatarInitials
        )

        binding.tvSettingsClientName.text = name
        binding.tvSettingsEmail.text = if (email.isNotBlank()) email else "No email configured on CBS"
        binding.tvSettingsPhone.text = "Phone: $phone"
        binding.tvSettingsAccount.text = "CBS Account: $account"
        binding.tvSettingsNid.text = if (nid.isNotBlank()) "National ID: $nid" else "National ID: Verified on CBS Core"
    }

    private fun showChangePinDialog() {
        val context = requireContext()
        val layout = android.widget.LinearLayout(context).apply {
            orientation = android.widget.LinearLayout.VERTICAL
            setPadding(50, 40, 50, 20)
        }
        val etOldPin = android.widget.EditText(context).apply {
            hint = "Current PIN"
            inputType = android.text.InputType.TYPE_CLASS_NUMBER or android.text.InputType.TYPE_NUMBER_VARIATION_PASSWORD
        }
        val etNewPin = android.widget.EditText(context).apply {
            hint = "New PIN (4 to 6 digits)"
            inputType = android.text.InputType.TYPE_CLASS_NUMBER or android.text.InputType.TYPE_NUMBER_VARIATION_PASSWORD
        }
        val etConfirmPin = android.widget.EditText(context).apply {
            hint = "Confirm New PIN"
            inputType = android.text.InputType.TYPE_CLASS_NUMBER or android.text.InputType.TYPE_NUMBER_VARIATION_PASSWORD
        }
        layout.addView(etOldPin)
        layout.addView(etNewPin)
        layout.addView(etConfirmPin)

        com.google.android.material.dialog.MaterialAlertDialogBuilder(context)
            .setTitle("🔒 Change Access PIN")
            .setView(layout)
            .setPositiveButton("Change PIN") { _, _ ->
                val oldPin = etOldPin.text.toString().trim()
                val newPin = etNewPin.text.toString().trim()
                val confirmPin = etConfirmPin.text.toString().trim()

                if (oldPin.isEmpty() || newPin.isEmpty() || confirmPin.isEmpty()) {
                    Toast.makeText(context, "All fields are required", Toast.LENGTH_SHORT).show()
                    return@setPositiveButton
                }
                if (newPin != confirmPin) {
                    Toast.makeText(context, "New PIN and Confirm PIN do not match", Toast.LENGTH_SHORT).show()
                    return@setPositiveButton
                }
                if (newPin.length < 4) {
                    Toast.makeText(context, "New PIN must be at least 4 digits", Toast.LENGTH_SHORT).show()
                    return@setPositiveButton
                }

                binding.btnChangePin.isEnabled = false
                viewModel.changePin(oldPin, newPin) { success, message ->
                    binding.btnChangePin.isEnabled = true
                    Toast.makeText(context, message, Toast.LENGTH_LONG).show()
                    if (success) {
                        // Optionally log out the user after PIN change
                    }
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    override fun onResume() {
        super.onResume()
        bindClientInfo()
    }

    override fun onDestroyView() {
        super.onDestroyView()
        _binding = null
    }
}
