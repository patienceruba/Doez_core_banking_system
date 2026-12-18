package com.doez.momo.ui.fragments

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Toast
import androidx.fragment.app.Fragment
import androidx.fragment.app.activityViewModels
import androidx.recyclerview.widget.LinearLayoutManager
import com.doez.momo.R
import com.doez.momo.data.session.SessionManager
import com.doez.momo.databinding.FragmentHomeBinding
import com.doez.momo.ui.MainActivity
import com.doez.momo.ui.MainViewModel
import com.doez.momo.ui.adapter.TransactionAdapter
import java.text.NumberFormat
import java.util.Locale
import java.math.BigDecimal
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Spinner
import android.widget.ArrayAdapter
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import androidx.lifecycle.lifecycleScope

class HomeFragment : Fragment() {

    private var _binding: FragmentHomeBinding? = null
    private val binding get() = _binding!!
    private val viewModel: MainViewModel by activityViewModels()
    private lateinit var adapter: TransactionAdapter

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?
    ): View {
        _binding = FragmentHomeBinding.inflate(inflater, container, false)
        return binding.root
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)

        adapter = TransactionAdapter()
        binding.rvRecentTransactions.layoutManager = LinearLayoutManager(requireContext())
        binding.rvRecentTransactions.adapter = adapter

        // Bind initial data from active session
        bindClientProfileData()

        // Swipe Refresh
        binding.swipeRefresh.setOnRefreshListener {
            viewModel.refreshDashboard()
        }

        // Refresh balance button
        binding.btnRefreshBalance.setOnClickListener {
            binding.swipeRefresh.isRefreshing = true
            viewModel.refreshDashboard()
            Toast.makeText(requireContext(), "Refreshing live CBS balance...", Toast.LENGTH_SHORT).show()
        }

        // Quick Push
        binding.btnQuickPush.setOnClickListener {
            (activity as? MainActivity)?.navigateToTab(R.id.nav_push)
        }

        // Quick Pull
        binding.btnQuickPull.setOnClickListener {
            (activity as? MainActivity)?.navigateToTab(R.id.nav_pull)
        }

        // Toggle balance visibility
        binding.btnToggleVisibility.setOnClickListener {
            val isHidden = SessionManager.isBalanceHidden()
            SessionManager.setBalanceHidden(!isHidden)
            updateBalanceVisibility()
        }

        // View All
        binding.tvViewAll.setOnClickListener {
            (activity as? MainActivity)?.navigateToTab(R.id.nav_history)
        }
        
        // Quick Services
        binding.btnServiceTransfer.setOnClickListener {
            (activity as? MainActivity)?.navigateToTab(R.id.nav_pull)
        }
        binding.btnServiceBills.setOnClickListener { showBillsDialog() }
        binding.btnServiceAirtime.setOnClickListener { showAirtimeDialog() }
        binding.btnServiceMore.setOnClickListener {
            (activity as? MainActivity)?.navigateToTab(R.id.nav_settings)
        }

        // Observer for live CBS client updates
        viewModel.clientProfile.observe(viewLifecycleOwner) { profile ->
            if (profile != null) {
                bindClientProfileData()
            }
        }

        // Health observer
        viewModel.health.observe(viewLifecycleOwner) { health ->
            if (health != null && health.databaseConnected && health.cbsConnected) {
                if (health.queuedCbsSyncs > 0) {
                    binding.tvHealthBadge.text = "SYNCING (${health.queuedCbsSyncs})"
                    binding.tvHealthBadge.setTextColor(requireContext().getColor(R.color.accent_yellow))
                } else {
                    binding.tvHealthBadge.text = "CBS LIVE"
                    binding.tvHealthBadge.setTextColor(requireContext().getColor(R.color.accent_teal))
                }
            } else if (health != null && !health.cbsConnected) {
                binding.tvHealthBadge.text = "CBS OFFLINE"
                binding.tvHealthBadge.setTextColor(requireContext().getColor(R.color.accent_rose))
            } else {
                binding.tvHealthBadge.text = "OFFLINE"
                binding.tvHealthBadge.setTextColor(requireContext().getColor(R.color.accent_rose))
            }
        }

        viewModel.transactions.observe(viewLifecycleOwner) { list ->
            adapter.submitList(list.take(5))
            binding.tvEmptyState.visibility = if (list.isEmpty()) View.VISIBLE else View.GONE
            
            // Calculate recent cash flow (using fetched transactions as proxy)
            val moneyIn = list.filter { it.direction == "PUSH" && it.status == "SUCCESSFUL" }.sumOf { it.amount }
            val moneyOut = list.filter { it.direction == "PULL" && it.status == "SUCCESSFUL" }.sumOf { it.amount }
            
            val fmt = NumberFormat.getNumberInstance(Locale.US)
            val currency = SessionManager.getCurrency()
            
            binding.tvMoneyIn.text = "${fmt.format(moneyIn)} $currency"
            binding.tvMoneyOut.text = "${fmt.format(moneyOut)} $currency"
        }

        viewModel.isLoading.observe(viewLifecycleOwner) { loading ->
            binding.swipeRefresh.isRefreshing = loading
        }

        // Initial Load
        viewModel.refreshDashboard()
    }

    private fun bindClientProfileData() {
        val clientName = SessionManager.getClientName().ifBlank { "Valued Customer" }
        val phone = SessionManager.getClientPhone()
        val accountNo = SessionManager.getAccountNumber()
        val productName = SessionManager.getProductName()
        val nationalId = SessionManager.getNationalId()

        // Initials
        val initials = clientName.split(" ")
            .filter { it.isNotBlank() }
            .take(2)
            .map { it.first().uppercaseChar() }
            .joinToString("")
            .ifEmpty { "CB" }

        binding.tvAvatarInitials.text = initials

        // Load Real CBS Client Photo
        val photoUrl = SessionManager.getClientPhotoUrl()
        com.doez.momo.data.util.ImageLoader.loadClientPhoto(
            coroutineScope = viewLifecycleOwner.lifecycleScope,
            photoPathOrUrl = photoUrl,
            imageView = binding.ivAvatarPhoto,
            fallbackView = binding.tvAvatarInitials
        )

        binding.tvClientName.text = clientName
        binding.tvClientPhone.text = phone
        binding.tvAccountProduct.text = productName.uppercase()
        binding.tvAccountNumber.text = "Acc: $accountNo"

        updateBalanceVisibility()

        binding.tvNidBadge.text = if (nationalId.isNotBlank()) "National ID: $nationalId" else "National ID: Verified on CBS Core"
    }

    private fun updateBalanceVisibility() {
        val availBalance = SessionManager.getAvailableBalance()
        val ledgerBalance = SessionManager.getLedgerBalance()
        val currency = SessionManager.getCurrency()
        val isHidden = SessionManager.isBalanceHidden()
        val fmt = NumberFormat.getNumberInstance(Locale.US)

        if (isHidden) {
            binding.tvBalanceAmount.text = "*** $currency"
            binding.tvLedgerBalance.text = "Ledger: *** $currency"
            binding.btnToggleVisibility.setImageResource(android.R.drawable.ic_menu_view)
        } else {
            binding.tvBalanceAmount.text = "${fmt.format(availBalance)} $currency"
            binding.tvLedgerBalance.text = "Ledger: ${fmt.format(ledgerBalance)} $currency"
            binding.btnToggleVisibility.setImageResource(android.R.drawable.ic_menu_close_clear_cancel) // A placeholder for hidden eye
        }
    }

    private fun showAirtimeDialog() {
        val context = requireContext()
        val layout = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(50, 40, 50, 20)
        }
        val etPhone = EditText(context).apply {
            hint = "Phone Number (e.g. 078XXXXXXX)"
            inputType = android.text.InputType.TYPE_CLASS_PHONE
            setText(SessionManager.getClientPhone())
        }
        val etAmount = EditText(context).apply {
            hint = "Amount (RWF)"
            inputType = android.text.InputType.TYPE_CLASS_NUMBER or android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL
        }
        layout.addView(etPhone)
        layout.addView(etAmount)

        MaterialAlertDialogBuilder(context)
            .setTitle("📱 Buy Airtime")
            .setView(layout)
            .setPositiveButton("Purchase") { _, _ ->
                val phone = etPhone.text.toString().trim()
                val amtStr = etAmount.text.toString().trim()
                if (phone.isNotEmpty() && amtStr.isNotEmpty()) {
                    try {
                        val amount = BigDecimal(amtStr)
                        viewModel.submitPull(amount, phone, SessionManager.getAccountNumber(), "Airtime Purchase")
                        Toast.makeText(context, "Processing airtime purchase...", Toast.LENGTH_SHORT).show()
                    } catch (e: Exception) {
                        Toast.makeText(context, "Invalid amount", Toast.LENGTH_SHORT).show()
                    }
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun showBillsDialog() {
        val context = requireContext()
        val layout = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(50, 40, 50, 20)
        }
        val billers = arrayOf("EUCL Electricity", "WASAC Water", "MTN Internet", "Canal+")
        val spinner = Spinner(context).apply {
            adapter = ArrayAdapter(context, android.R.layout.simple_spinner_dropdown_item, billers)
        }
        val etAccount = EditText(context).apply {
            hint = "Meter / Reference Number"
            inputType = android.text.InputType.TYPE_CLASS_TEXT
            setPadding(0, 40, 0, 20)
        }
        val etAmount = EditText(context).apply {
            hint = "Amount (RWF)"
            inputType = android.text.InputType.TYPE_CLASS_NUMBER or android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL
        }
        layout.addView(spinner)
        layout.addView(etAccount)
        layout.addView(etAmount)

        MaterialAlertDialogBuilder(context)
            .setTitle("🧾 Pay Bills")
            .setView(layout)
            .setPositiveButton("Pay") { _, _ ->
                val biller = spinner.selectedItem.toString()
                val acc = etAccount.text.toString().trim()
                val amtStr = etAmount.text.toString().trim()
                if (acc.isNotEmpty() && amtStr.isNotEmpty()) {
                    try {
                        val amount = BigDecimal(amtStr)
                        val destination = "Biller: $biller"
                        viewModel.submitPull(amount, destination, SessionManager.getAccountNumber(), "Bill Payment: $acc")
                        Toast.makeText(context, "Processing bill payment...", Toast.LENGTH_SHORT).show()
                    } catch (e: Exception) {
                        Toast.makeText(context, "Invalid amount", Toast.LENGTH_SHORT).show()
                    }
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    override fun onResume() {
        super.onResume()
        bindClientProfileData()
    }

    override fun onDestroyView() {
        super.onDestroyView()
        _binding = null
    }
}
