package com.doez.momo.ui.adapter

import android.graphics.Color
import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import com.doez.momo.data.model.MoMoTransaction
import com.doez.momo.databinding.ItemTransactionBinding
import java.text.NumberFormat
import java.util.Locale

class TransactionAdapter(
    private val onItemClick: ((MoMoTransaction) -> Unit)? = null
) : ListAdapter<MoMoTransaction, TransactionAdapter.TransactionViewHolder>(DiffCallback) {

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): TransactionViewHolder {
        val binding = ItemTransactionBinding.inflate(
            LayoutInflater.from(parent.context), parent, false
        )
        return TransactionViewHolder(binding)
    }

    override fun onBindViewHolder(holder: TransactionViewHolder, position: Int) {
        holder.bind(getItem(position))
    }

    inner class TransactionViewHolder(
        private val binding: ItemTransactionBinding
    ) : RecyclerView.ViewHolder(binding.root) {

        fun bind(tx: MoMoTransaction) {
            val formatter = NumberFormat.getNumberInstance(Locale.US)
            val formattedAmount = formatter.format(tx.amount)

            val title = if (!tx.payerMessage.isNullOrBlank()) tx.payerMessage else (tx.payeeNote ?: "CBS Transaction")
            val dateStr = tx.createdAt.replace("T", " ").take(16)
            binding.tvPhoneNumber.text = title
            binding.tvTransactionNote.text = "$dateStr • ${if (tx.phoneNumber.isNotBlank()) tx.phoneNumber else (tx.cbsAccountNumber ?: "")}"
            binding.tvReferenceId.text = "Ref: ${tx.referenceId.take(8).uppercase()}..."

            if (tx.direction == "PUSH") {
                binding.tvDirectionIcon.text = "📥"
                binding.tvAmount.text = "+ $formattedAmount RWF"
                binding.tvAmount.setTextColor(Color.parseColor("#10B981")) // Green
            } else {
                binding.tvDirectionIcon.text = "📤"
                binding.tvAmount.text = "- $formattedAmount RWF"
                binding.tvAmount.setTextColor(Color.parseColor("#F43F5E")) // Red
            }

            binding.tvStatusPill.text = tx.status
            when (tx.status) {
                "SUCCESSFUL" -> {
                    binding.tvStatusPill.setTextColor(Color.parseColor("#10B981"))
                }
                "PENDING" -> {
                    binding.tvStatusPill.setTextColor(Color.parseColor("#F59E0B"))
                }
                else -> {
                    binding.tvStatusPill.setTextColor(Color.parseColor("#EF4444"))
                }
            }

            binding.root.setOnClickListener {
                onItemClick?.invoke(tx)
            }
        }
    }

    companion object DiffCallback : DiffUtil.ItemCallback<MoMoTransaction>() {
        override fun areItemsTheSame(oldItem: MoMoTransaction, newItem: MoMoTransaction): Boolean {
            return oldItem.id == newItem.id
        }

        override fun areContentsTheSame(oldItem: MoMoTransaction, newItem: MoMoTransaction): Boolean {
            return oldItem == newItem
        }
    }
}

