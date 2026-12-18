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
import com.doez.momo.databinding.FragmentPullBinding
import com.doez.momo.ui.MainViewModel
import java.math.BigDecimal
import java.text.NumberFormat
import java.util.Locale

class PullFragment : Fragment() {

    private var _binding: FragmentPullBinding? = null
    private val binding get() = _binding!!
    private val viewModel: MainViewModel by activityViewModels()

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?
    ): View {
        _binding = FragmentPullBinding.inflate(inflater, container, false)
        return binding.root
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)

        // The debit source account is ALWAYS the client's current logged-in CBS account
        val currentAccount = SessionManager.getAccountNumber()
        val productName = SessionManager.getProductName()
        val clientPhone = SessionManager.getClientPhone()
        val availBal = SessionManager.getAvailableBalance()
        val cur = SessionManager.getCurrency()

        binding.tvPullSourceAccount.text = "$productName: $currentAccount"

        binding.tilPullAmount.helperText = "Available: ${NumberFormat.getNumberInstance(Locale.US).format(availBal)} $cur"

        binding.btnSubmitPull.setOnClickListener {
            val amountStr = binding.etPullAmount.text.toString().trim()
            val destination = binding.etPullPhone.text.toString().trim()
            val memo = binding.etPullMemo.text.toString().trim()

            if (amountStr.isEmpty()) {
                binding.tilPullAmount.error = "Please enter an amount"
                return@setOnClickListener
            }
            binding.tilPullAmount.error = null

            if (destination.isEmpty() || destination.length < 8) {
                binding.tilPullPhone.error = "Please enter destination phone number or CBS account number"
                return@setOnClickListener
            }
            binding.tilPullPhone.error = null

            val amount = try {
                BigDecimal(amountStr)
            } catch (e: Exception) {
                binding.tilPullAmount.error = "Invalid amount"
                return@setOnClickListener
            }

            if (amount > availBal) {
                binding.tilPullAmount.error = "Insufficient funds in Current Account ($cur ${NumberFormat.getNumberInstance(Locale.US).format(availBal)})"
                return@setOnClickListener
            }

            binding.btnSubmitPull.isEnabled = false
            binding.pbPullLoading.visibility = View.VISIBLE
            binding.tvPullResultMessage.visibility = View.GONE

            // Automatically withdraw/transfer from current account to destination
            viewModel.submitPull(amount, destination, currentAccount, memo)
        }

        viewModel.health.observe(viewLifecycleOwner) { health ->
            if (health != null && !health.cbsConnected) {
                binding.btnSubmitPull.isEnabled = false
                binding.tvPullResultMessage.visibility = View.VISIBLE
                binding.tvPullResultMessage.text = "⚠️ CBS Core Banking is currently offline for maintenance.\nOutward disbursements are temporarily paused for your account protection."
                binding.tvPullResultMessage.setTextColor(Color.parseColor("#F59E0B"))
            } else if (health != null && health.cbsConnected) {
                if (binding.pbPullLoading.visibility != View.VISIBLE) {
                    binding.btnSubmitPull.isEnabled = true
                }
            }
        }

        viewModel.operationResult.observe(viewLifecycleOwner) { result ->
            binding.btnSubmitPull.isEnabled = true
            binding.pbPullLoading.visibility = View.GONE
            binding.tvPullResultMessage.visibility = View.VISIBLE

            result.onSuccess { tx ->
                binding.tvPullResultMessage.text = "✅ Funds Disbursed Successfully!\nDebited: $currentAccount\nDestination: ${tx.phoneNumber}\nRef: ${tx.referenceId.take(8)}..."
                binding.tvPullResultMessage.setTextColor(Color.parseColor("#10B981"))
                Toast.makeText(requireContext(), "Disbursement sent to ${tx.phoneNumber}", Toast.LENGTH_LONG).show()
                binding.etPullAmount.text?.clear()
            }.onFailure { err ->
                binding.tvPullResultMessage.text = "❌ Error: ${err.message}"
                binding.tvPullResultMessage.setTextColor(Color.parseColor("#EF4444"))
            }
        }
    }

    override fun onDestroyView() {
        super.onDestroyView()
        _binding = null
    }
}
