import unittest
from datetime import datetime
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

from app.account.models import Account, AccountBalance, AccountHolder
from app.client.models import Client
from app.loans.models import Loan, LoanDisbursement, LoanRepayment, LoanRepaymentTransactionLink
from app.reconciliation.services import (
    _get_loan_reconciliation_by_account,
    _opening_balance_from_history,
    get_client_accounts_reconciliation,
)
from app.transactions.models import Transaction, TransactionFee


class LoanAccountReconciliationTests(unittest.TestCase):
    def setUp(self):
        self.institution_id = uuid4()
        self.customer_account_id = uuid4()
        self.loan_account_id = uuid4()
        self.loan_id = uuid4()
        self.disbursement_id = uuid4()
        self.repayment_id = uuid4()
        self.disbursement_transaction_id = uuid4()
        self.fee_transaction_id = uuid4()
        self.source_debit_id = uuid4()
        self.loan_credit_id = uuid4()

        self.loan = SimpleNamespace(
            id=self.loan_id,
            institution_id=self.institution_id,
            account_id=self.loan_account_id,
            disbursement_account_id=self.customer_account_id,
            currency_code="USD",
        )
        self.disbursement = SimpleNamespace(
            id=self.disbursement_id,
            loan_id=self.loan_id,
            disbursement_account_id=self.customer_account_id,
            transaction_id=self.disbursement_transaction_id,
            amount=Decimal("100"),
            fee_amount=Decimal("2"),
            fee_transaction_id=self.fee_transaction_id,
        )
        self.repayment = SimpleNamespace(
            id=self.repayment_id,
            loan_id=self.loan_id,
            transaction_id=self.loan_credit_id,
            amount=Decimal("25"),
            currency_code="USD",
        )
        self.link = SimpleNamespace(
            repayment_id=self.repayment_id,
            source_debit_transaction_id=self.source_debit_id,
            loan_credit_transaction_id=self.loan_credit_id,
        )

    def _run_check(self, transactions, corrections=None, teller_transactions=None):
        loan_db = MagicMock()
        query_results = [
            [self.loan],
            [self.disbursement],
            [self.repayment],
            [self.link],
            corrections or [],
        ]
        loan_db.query.side_effect = [
            self._query_result(rows) for rows in query_results
        ]

        cbs_db = MagicMock()
        cbs_query = MagicMock()
        cbs_query.filter.return_value.all.side_effect = [transactions, teller_transactions or []]
        cbs_db.query.return_value = cbs_query

        with patch("app.database.LoansSessionLocal", return_value=loan_db):
            result = _get_loan_reconciliation_by_account(
                cbs_db,
                self.institution_id,
                [self.customer_account_id, self.loan_account_id],
            )
        loan_db.close.assert_called_once()
        return result

    @staticmethod
    def _query_result(rows):
        query = MagicMock()
        query.filter.return_value.all.return_value = rows
        return query

    def _transaction(self, transaction_id, account_id, amount, direction):
        return SimpleNamespace(
            id=transaction_id,
            account_id=account_id,
            amount=Decimal(amount),
            direction_code=direction,
            currency_code="USD",
            status_code="POSTED",
        )

    def test_valid_disbursement_fee_and_repayment_postings_balance(self):
        transactions = [
            self._transaction(self.disbursement_transaction_id, self.customer_account_id, "100", "CREDIT"),
            self._transaction(self.fee_transaction_id, self.customer_account_id, "2", "DEBIT"),
            self._transaction(self.source_debit_id, self.customer_account_id, "25", "DEBIT"),
            self._transaction(self.loan_credit_id, self.loan_account_id, "25", "CREDIT"),
        ]

        result = self._run_check(transactions)

        customer = result[self.customer_account_id]
        self.assertEqual(customer["disbursement_amount"], Decimal("100"))
        self.assertEqual(customer["disbursement_fee_amount"], Decimal("2"))
        self.assertEqual(customer["repayment_amount"], Decimal("25"))
        self.assertEqual(customer["issue_count"], 0)
        self.assertEqual(result[self.loan_account_id]["issue_count"], 0)

    def test_cash_disbursement_reconciles_against_loan_and_teller_transactions(self):
        teller_transaction_id = uuid4()
        disbursement_request_id = uuid4()
        teller_session_id = uuid4()
        teller_drawer_id = uuid4()
        self.disbursement.teller_transaction_id = teller_transaction_id
        self.disbursement.disbursement_request_id = disbursement_request_id
        self.disbursement.transaction_id = self.disbursement_transaction_id
        self.disbursement.disbursement_account_id = None
        transactions = [
            self._transaction(self.disbursement_transaction_id, self.loan_account_id, "100", "DEBIT"),
            self._transaction(self.source_debit_id, self.customer_account_id, "25", "DEBIT"),
            self._transaction(self.loan_credit_id, self.loan_account_id, "25", "CREDIT"),
        ]
        teller_transactions = [
            SimpleNamespace(
                id=teller_transaction_id,
                transaction_type="LOAN_DISBURSEMENT",
                direction="OUT",
                amount=Decimal("98"),
                currency_code="USD",
                status="COMPLETED",
                transaction_id=self.disbursement_transaction_id,
                session_id=teller_session_id,
                drawer_id=teller_drawer_id,
            ),
            SimpleNamespace(
                id=uuid4(),
                reference_number=f"LNDSB-FUND-{disbursement_request_id.hex.upper()}",
                transaction_type="LOAN_DISBURSEMENT_FUNDING",
                direction="IN",
                amount=Decimal("98"),
                currency_code="USD",
                status="COMPLETED",
                session_id=teller_session_id,
                drawer_id=teller_drawer_id,
            )
        ]

        result = self._run_check(transactions, teller_transactions=teller_transactions)

        self.assertEqual(result[self.customer_account_id]["disbursement_amount"], Decimal("0"))
        self.assertEqual(result[self.customer_account_id]["issue_count"], 0)
        loan_account = result[self.loan_account_id]
        self.assertEqual(loan_account["disbursement_amount"], Decimal("100"))
        self.assertEqual(loan_account["disbursement_fee_amount"], Decimal("0"))
        self.assertEqual(loan_account["issue_count"], 0)

        missing_teller_result = self._run_check(transactions, teller_transactions=[])
        self.assertEqual(missing_teller_result[self.loan_account_id]["issue_count"], 2)
        self.assertEqual(missing_teller_result[self.loan_account_id]["variance"], Decimal("196"))

    def test_missing_repayment_transaction_is_reported_on_source_account(self):
        transactions = [
            self._transaction(self.disbursement_transaction_id, self.customer_account_id, "100", "CREDIT"),
            self._transaction(self.fee_transaction_id, self.customer_account_id, "2", "DEBIT"),
            self._transaction(self.loan_credit_id, self.loan_account_id, "25", "CREDIT"),
        ]

        result = self._run_check(transactions)

        customer = result[self.customer_account_id]
        self.assertEqual(customer["issue_count"], 1)
        self.assertEqual(customer["variance"], Decimal("25"))

    def test_disbursement_amount_mismatch_is_reported(self):
        transactions = [
            self._transaction(self.disbursement_transaction_id, self.customer_account_id, "99", "CREDIT"),
            self._transaction(self.fee_transaction_id, self.customer_account_id, "2", "DEBIT"),
            self._transaction(self.source_debit_id, self.customer_account_id, "25", "DEBIT"),
            self._transaction(self.loan_credit_id, self.loan_account_id, "25", "CREDIT"),
        ]

        result = self._run_check(transactions)

        customer = result[self.customer_account_id]
        self.assertEqual(customer["issue_count"], 1)
        self.assertEqual(customer["variance"], Decimal("1"))

    def test_fully_corrected_repayment_checks_refund_postings(self):
        correction_id = uuid4()
        refund_id = uuid4()
        loan_correction_id = uuid4()
        correction = SimpleNamespace(
            id=correction_id,
            loan_id=self.loan_id,
            account_transaction_id=self.source_debit_id,
            refund_transaction_id=refund_id,
            loan_account_transaction_id=loan_correction_id,
            amount=Decimal("25"),
            currency_code="USD",
            status_code="APPROVED",
        )
        reversed_source_transaction = self._transaction(
            self.source_debit_id,
            self.customer_account_id,
            "25",
            "DEBIT",
        )
        reversed_source_transaction.status_code = "REVERSED"
        transactions = [
            self._transaction(self.disbursement_transaction_id, self.customer_account_id, "100", "CREDIT"),
            self._transaction(self.fee_transaction_id, self.customer_account_id, "2", "DEBIT"),
            reversed_source_transaction,
            self._transaction(self.loan_credit_id, self.loan_account_id, "25", "CREDIT"),
            self._transaction(refund_id, self.customer_account_id, "25", "CREDIT"),
            self._transaction(loan_correction_id, self.loan_account_id, "25", "DEBIT"),
        ]

        result = self._run_check(transactions, [correction])

        self.assertEqual(result[self.customer_account_id]["issue_count"], 0)
        self.assertEqual(result[self.loan_account_id]["issue_count"], 0)


class TransactionBalanceReconciliationTests(unittest.TestCase):
    def test_cash_opening_snapshot_is_used_as_opening_balance(self):
        history = SimpleNamespace(
            transaction_id=None,
            recorded_at=datetime(2024, 1, 1),
            balance=Decimal("50"),
        )

        result = _opening_balance_from_history(
            history,
            first_transaction_at=None,
            has_opening_credit_transaction=False,
        )

        self.assertEqual(result, Decimal("50"))

    def test_source_funded_opening_is_not_counted_twice(self):
        history = SimpleNamespace(
            transaction_id=None,
            recorded_at=SimpleNamespace(),
            balance=Decimal("50"),
        )

        result = _opening_balance_from_history(
            history,
            first_transaction_at=None,
            has_opening_credit_transaction=True,
        )

        self.assertEqual(result, Decimal("0"))

    def test_history_created_after_first_transaction_is_not_opening_balance(self):
        history = SimpleNamespace(
            transaction_id=None,
            recorded_at=datetime(2024, 1, 2),
            balance=Decimal("75"),
        )

        result = _opening_balance_from_history(
            history,
            first_transaction_at=datetime(2024, 1, 1),
            has_opening_credit_transaction=False,
        )

        self.assertEqual(result, Decimal("0"))

    def test_unlinked_balance_snapshot_is_reported_as_transaction_variance(self):
        account_id = uuid4()
        institution_id = uuid4()
        account = SimpleNamespace(
            id=account_id,
            institution_id=institution_id,
            account_number="001",
            account_type_code="SAVINGS",
            currency_code="RWF",
            status_code="ACTIVE",
            account_product_id=None,
            branch_id=None,
            opened_date=None,
        )
        balance = SimpleNamespace(
            account_id=account_id,
            ledger_balance=Decimal("5523318"),
            available_balance=Decimal("5523318"),
            blocked_amount=Decimal("0"),
        )
        tx_totals = SimpleNamespace(
            account_id=account_id,
            credits=Decimal("7043918"),
            debits=Decimal("1620000"),
            tx_count=16,
            last_tx_date=None,
        )

        def query_result(rows):
            query = MagicMock()
            query.filter.return_value = query
            query.join.return_value = query
            query.outerjoin.return_value = query
            query.order_by.return_value = query
            query.group_by.return_value = query
            query.all.return_value = rows
            return query

        db = MagicMock()
        db.query.side_effect = [
            query_result([account]),
            query_result([balance]),
            query_result([]),
            query_result([tx_totals]),
            query_result([]),
            query_result([]),
            query_result([]),
        ]

        with patch(
            "app.reconciliation.services._get_loan_reconciliation_by_account",
            return_value={},
        ):
            result = get_client_accounts_reconciliation(db, institution_id)

        item = result.items[0]
        self.assertEqual(item.opening_balance, Decimal("0"))
        self.assertEqual(item.calculated_tx_balance, Decimal("5423918"))
        self.assertEqual(item.tx_variance, Decimal("99400"))
        self.assertEqual(item.reconciliation_status, "DISCREPANCY")


if __name__ == "__main__":
    unittest.main()
