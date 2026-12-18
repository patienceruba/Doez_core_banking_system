import unittest
from datetime import date, datetime
from decimal import Decimal
from uuid import uuid4
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.eod.models import EODRun
from app.eod.schemas import EODRunSummary
from app.eod.services import get_business_date, get_eod_run, list_eod_runs
from app.system.models import BusinessDate
from microservices.db_bootstrap import import_all_models


class EODCumulativeTotalsTests(unittest.TestCase):
    def setUp(self):
        import_all_models()
        self.engine = create_engine("sqlite:///:memory:")
        EODRun.__table__.create(self.engine)
        BusinessDate.__table__.create(self.engine)
        self.session = sessionmaker(bind=self.engine)()
        self.institution_id = uuid4()
        self.runs = [
            self._add_run(date(2026, 12, 1), "COMPLETED", "10", "3"),
            self._add_run(date(2026, 12, 2), "FAILED", "100", "100"),
            self._add_run(date(2026, 12, 3), "COMPLETED", "20", "7"),
            self._add_run(date(2026, 12, 4), "COMPLETED", "30", "8"),
        ]
        self.session.commit()

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def _add_run(self, business_date, status_code, interest, penalty):
        run = EODRun(
            institution_id=self.institution_id,
            business_date=business_date,
            status_code=status_code,
            total_accounts_processed=0,
            total_loans_processed=0,
            total_interest_accrued=Decimal(interest),
            total_penalties_accrued=Decimal(penalty),
            total_dormant_marked=0,
        )
        self.session.add(run)
        return run

    def test_list_cumulative_totals_include_history_before_page_and_completed_runs_only(self):
        runs = list_eod_runs(self.session, self.institution_id, limit=2)

        self.assertEqual([run.business_date for run in runs], [date(2026, 12, 4), date(2026, 12, 3)])
        self.assertEqual(runs[0].cumulative_interest_accrued, Decimal("60.0000"))
        self.assertEqual(runs[0].cumulative_penalties_accrued, Decimal("18.0000"))
        self.assertEqual(runs[1].cumulative_interest_accrued, Decimal("30.0000"))
        self.assertEqual(runs[1].cumulative_penalties_accrued, Decimal("10.0000"))
        self.assertEqual(EODRunSummary.model_validate(runs[0]).cumulative_penalties_accrued, Decimal("18.0000"))

    def test_run_detail_includes_cumulative_penalties(self):
        run = get_eod_run(self.session, self.runs[-1].id)

        self.assertEqual(run.cumulative_penalties_accrued, Decimal("18.0000"))

    def test_failed_run_releases_orphaned_business_date_lock(self):
        business_date = BusinessDate(
            institution_id=self.institution_id,
            current_date=date.today(),
            status_code="EOD_RUNNING",
        )
        failed_run = self._add_run(date.today(), "FAILED", "0", "0")
        failed_run.completed_at = datetime.utcnow()
        self.session.add(business_date)
        self.session.commit()

        with patch("app.fees.services.charge_monthly_maintenance_fees"), patch(
            "app.eod.services._ensure_failed_eod_notification"
        ):
            result = get_business_date(self.session, self.institution_id)

        self.assertEqual(result.status_code, "OPEN")
        self.assertTrue(result.can_run_eod)

    def test_active_run_preserves_business_date_lock(self):
        business_date = BusinessDate(
            institution_id=self.institution_id,
            current_date=date.today(),
            status_code="EOD_RUNNING",
        )
        self._add_run(date.today(), "RUNNING", "0", "0")
        self.session.add(business_date)
        self.session.commit()

        with patch("app.fees.services.charge_monthly_maintenance_fees"):
            result = get_business_date(self.session, self.institution_id)

        self.assertEqual(result.status_code, "EOD_RUNNING")
        self.assertFalse(result.can_transact)
        self.assertFalse(result.can_run_eod)

    def test_active_run_blocks_transactions_before_business_date_lock_is_set(self):
        business_date = BusinessDate(
            institution_id=self.institution_id,
            current_date=date.today(),
            status_code="OPEN",
        )
        self._add_run(date.today(), "RUNNING", "0", "0")
        self.session.add(business_date)
        self.session.commit()

        with patch("app.fees.services.charge_monthly_maintenance_fees"):
            result = get_business_date(self.session, self.institution_id)

        self.assertEqual(result.status_code, "OPEN")
        self.assertFalse(result.can_transact)
        self.assertFalse(result.can_run_eod)


if __name__ == "__main__":
    unittest.main()
