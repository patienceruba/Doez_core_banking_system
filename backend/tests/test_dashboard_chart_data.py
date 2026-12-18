import unittest
from datetime import date
from decimal import Decimal
from unittest.mock import MagicMock

from app.dashboard.services import _get_daily_transaction_series


class DashboardDailyTransactionSeriesTests(unittest.TestCase):
    @staticmethod
    def _query(rows):
        query = MagicMock()
        query.join.return_value = query
        query.filter.return_value = query
        query.group_by.return_value = query
        query.all.return_value = rows
        return query

    def test_builds_daily_credit_and_debit_series_from_journal_entries(self):
        db = MagicMock()
        db.query.side_effect = [
            self._query([(date(2026, 12, 10), Decimal("125.50"), Decimal("80.25"))]),
            self._query([
                ("2026-12-10", "IN", Decimal("900")),
                ("2026-12-11", "IN", Decimal("30")),
            ]),
        ]

        credits, debits = _get_daily_transaction_series(
            db, None, date(2026, 12, 9), date(2026, 12, 11)
        )

        self.assertEqual(credits, [0.0, 80.25, 30.0])
        self.assertEqual(debits, [0.0, 125.5, 0.0])
        self.assertEqual(db.query.call_count, 2)

    def test_uses_teller_rows_when_daily_journal_series_is_empty(self):
        db = MagicMock()
        db.query.side_effect = [
            self._query([]),
            self._query([
                ("2026-12-10", "IN", Decimal("200")),
                ("2026-12-10", "OUT", Decimal("75")),
            ]),
        ]

        credits, debits = _get_daily_transaction_series(
            db, None, date(2026, 12, 9), date(2026, 12, 11)
        )

        self.assertEqual(credits, [0.0, 200.0, 0.0])
        self.assertEqual(debits, [0.0, 75.0, 0.0])
        self.assertEqual(db.query.call_count, 2)


if __name__ == "__main__":
    unittest.main()
