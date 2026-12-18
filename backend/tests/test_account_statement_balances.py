import unittest
from datetime import date, datetime
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

from app.account.models import AccountBalance
from app.account.services import AccountService
from app.transactions.models import Transaction


class AccountStatementBalanceTests(unittest.TestCase):
    def setUp(self):
        self.account_id = uuid4()
        self.account = SimpleNamespace(
            id=self.account_id,
            account_number="001",
            account_type_code="SAVINGS",
            currency_code="RWF",
            status_code="ACTIVE",
            holders=[],
            branch_id=None,
            product=None,
        )

    @staticmethod
    def _transaction(amount, direction, transaction_date, status="POSTED"):
        return SimpleNamespace(
            id=uuid4(),
            amount=Decimal(amount),
            direction_code=direction,
            value_date=transaction_date,
            created_at=datetime.combine(transaction_date, datetime.min.time()),
            status_code=status,
            external_reference=None,
            transaction_type_code="DEPOSIT",
            narrative="Statement test",
            description=None,
        )

    def _balance_query(self, ledger_balance):
        query = MagicMock()
        query.filter.return_value.first.return_value = SimpleNamespace(
            ledger_balance=Decimal(ledger_balance),
            available_balance=Decimal(ledger_balance),
        )
        return query

    @patch.object(AccountService, "get_account")
    def test_unfiltered_statement_does_not_infer_an_opening_balance(self, get_account):
        get_account.return_value = self.account
        statement_query = MagicMock()
        statement_query.filter.return_value = statement_query
        statement_query.order_by.return_value.limit.return_value.all.return_value = [
            self._transaction("1000000", "CREDIT", date(2026, 10, 15)),
        ]
        db = MagicMock()
        db.query.side_effect = [
            self._balance_query("1099400"),
            statement_query,
        ]

        statement = AccountService.get_account_statement(db, self.account_id)

        self.assertEqual(statement["opening_balance"], 0)
        self.assertEqual(statement["closing_balance"], 1000000)
        self.assertEqual(statement["ledger_balance"], 1099400)

    @patch.object(AccountService, "get_account")
    def test_filtered_statement_uses_prior_posted_transactions_as_opening(self, get_account):
        get_account.return_value = self.account
        statement_query = MagicMock()
        statement_query.filter.return_value = statement_query
        statement_query.order_by.return_value.limit.return_value.all.return_value = [
            self._transaction("30", "CREDIT", date(2026, 10, 16)),
        ]
        prior_query = MagicMock()
        prior_query.filter.return_value.all.return_value = [
            self._transaction("120", "CREDIT", date(2026, 10, 15)),
        ]
        db = MagicMock()
        db.query.side_effect = [
            self._balance_query("150"),
            statement_query,
            prior_query,
        ]

        statement = AccountService.get_account_statement(
            db,
            self.account_id,
            start_date="2026-10-16",
        )

        self.assertEqual(statement["opening_balance"], 120)
        self.assertEqual(statement["closing_balance"], 150)


if __name__ == "__main__":
    unittest.main()
