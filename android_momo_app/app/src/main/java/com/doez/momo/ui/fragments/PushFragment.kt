package com.doez.momo.ui.fragments

import android.graphics.Color
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Toast
import androidx.fragment.app.Fragment
import androidx.fragment.app.activityViewModels
import com.doez.momo.data.session.SessionManager
import com.doez.momo.databinding.FragmentPushBinding
import com.doez.momo.ui.MainViewModel
import java.math.BigDecimal

class PushFragment : Fragment() {

    private var _binding: FragmentPushBinding? = null
    private val binding get() = _binding!!
    private val viewModel: MainViewModel by activityViewModels()

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?
    ): View {
        _binding = FragmentPushBinding.inflate(inflater, container, false)
        return binding.root
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)

        // The target account is ALWAYS the client's current logged-in CBS account
        val currentAccount = SessionManager.getAccountNumber()
        val productName = SessionManager.getProductName()
        val clientPhone = SessionManager.getClientPhone()

        binding.tvPushTargetAccount.text = "$productName: $currentAccount"

        if (binding.etPhone.text.isNullOrEmpty()) {
            binding.etPhone.setText(clientPhone)
        }

        binding.btnSubmitPush.setOnClickListener {
            val amountStr = binding.etAmount.text.toString().trim()
            val phone = binding.etPhone.text.toString().trim()
            val memo = binding.etMemo.text.toString().trim()

            if (amountStr.isEmpty()) {
                binding.tilAmount.error = "Please enter an amount"
                return@setOnClickListener
            }
            binding.tilAmount.error = null

            if (phone.isEmpty() || phone.length < 8) {
                binding.tilPhone.error = "Please enter a valid phone number"
                return@setOnClickListener
            }
            binding.tilPhone.error = null

            val amount = try {
                BigDecimal(amountStr)
            } catch (e: Exception) {
                binding.tilAmount.error = "Invalid amount"
                return@setOnClickListener
            }

            binding.btnSubmitPush.isEnabled = false
            binding.pbLoading.visibility = View.VISIBLE
            binding.tvResultMessage.visibility = View.GONE

            // Automatically deposit into current account
            viewModel.submitPush(amount, phone, currentAccount, memo)
        }

        viewModel.operationResult.observe(viewLifecycleOwner) { result ->
            binding.btnSubmitPush.isEnabled = true
            binding.pbLoading.visibility = View.GONE
            binding.tvResultMessage.visibility = View.VISIBLE

            result.onSuccess { tx ->
                val currentPhone = binding.etPhone.text.toString().trim()
                if (tx.cbsSynced) {
                    binding.tvResultMessage.text = "✅ MoMo Push Prompt Dispatched & CBS Credited!\nTarget Account: $currentAccount\nRef: ${tx.referenceId.take(8)}...\nStatus: ${tx.status}"
                    binding.tvResultMessage.setTextColor(Color.parseColor("#10B981"))
                } else {
                    binding.tvResultMessage.text = "✅ MoMo Push Dispatched (Queued for CBS)!\nTarget Account: $currentAccount\nRef: ${tx.referenceId.take(8)}...\nCBS is offline; funds are safe and will auto-credit upon reconnection."
                    binding.tvResultMessage.setTextColor(Color.parseColor("#F59E0B"))
                }
                Toast.makeText(requireContext(), "Deposit prompt sent to $currentPhone!", Toast.LENGTH_LONG).show()
                binding.etAmount.text?.clear()
            }.onFailure { err ->
                binding.tvResultMessage.text = "❌ Error: ${err.message}"
                binding.tvResultMessage.setTextColor(Color.parseColor("#EF4444"))
            }
        }
    }

    override fun onDestroyView() {
        super.onDestroyView()
        _binding = null
    }
}
