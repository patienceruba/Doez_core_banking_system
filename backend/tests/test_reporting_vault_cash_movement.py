import unittest
from datetime import datetime
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import MagicMock, call, patch
from uuid import uuid4

from app.institution.models import Branch
from app.repoting.models import ReportDefinition
from app.repoting.services import execute_report
from app.teller.models import TellerVault, VaultTransfer


class StubQuery:
    def __init__(self, *, first=None, rows=None):
        self.first_result = first
        self.rows = rows or []
        self.filters = []

    def filter(self, *criteria):
        self.filters.extend(criteria)
        return self

    def join(self, *_args):
        return self

    def order_by(self, *_args):
        return self

    def limit(self, *_args):
        return self

    def first(self):
        return self.first_result

    def all(self):
        return self.rows


class VaultCashMovementReportTests(unittest.TestCase):
    def test_report_fetches_branch_names_from_identity_database(self):
        branch_id = uuid4()
        institution_id = uuid4()
        teller_id = uuid4()
        definition = SimpleNamespace(
            id=uuid4(),
            code="REP_VAULT_CASH_MOVEMENT",
            name="Branch Vault Physical Cash Inflow & Outflow",
            category_code="OPERATIONS",
            description="",
            required_permission=None,
        )
        transfer = SimpleNamespace(
            amount=Decimal("125.50"),
            direction="VAULT_TO_DRAWER",
            transferred_at=datetime(2026, 12, 9, 10, 30),
            requested_at=datetime(2026, 12, 9, 10, 0),
            transfer_number="VT-001",
            currency_code="RWF",
            status="COMPLETED",
            reason="Till replenishment",
        )
        vault = SimpleNamespace(branch_id=branch_id)
        report_db = MagicMock()
        transfer_query = StubQuery(rows=[(transfer, vault)])
        report_db.query.side_effect = [
            StubQuery(first=definition),
            transfer_query,
        ]
        identity_db = MagicMock()
        identity_db.query.return_value = StubQuery(
            rows=[SimpleNamespace(id=branch_id, name="Kigali Main Branch")]
        )
        identity_session = MagicMock()
        identity_session.__enter__.return_value = identity_db
        identity_session.__exit__.return_value = False

        with patch("app.config.database.IdentitySessionLocal", return_value=identity_session):
            report = execute_report(
                db=report_db,
                report_code="REP_VAULT_CASH_MOVEMENT",
                institution_id=institution_id,
                parameters={"teller_id": str(teller_id)},
                limit=100,
            )

        report_db.query.assert_any_call(VaultTransfer, TellerVault)
        self.assertNotIn(call(Branch), report_db.query.call_args_list)
        self.assertTrue(
            any("vault_transfers.requested_by" in str(criteria)
                and "vault_transfers.executed_by" in str(criteria)
                for criteria in transfer_query.filters)
        )
        identity_db.query.assert_called_once_with(Branch)
        self.assertEqual(report["total_rows"], 1)
        self.assertEqual(report["rows"][0]["branch"], "Kigali Main Branch")
        self.assertEqual(report["rows"][0]["amount"], 125.5)


if __name__ == "__main__":
    unittest.main()
