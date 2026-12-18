import unittest
from datetime import date, datetime
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock, patch
from uuid import uuid4
from fastapi import HTTPException
from sqlalchemy.orm.attributes import set_committed_value

from app.loans.policies import (
    _mandated_payment_amount,
    _remaining_installment_amount,
    auto_collect_due_loan_repayments,
    set_auto_repayment_mandate,
    _sort_due_obligations,
)
from app.eod.services import _EOD_TRANSACTION_CONTEXT_KEY, enforce_eod_transaction_guard
from app.gl.models import JournalEntry, _guard_posted_je_update
from app.account.models import Account
from app.loans.models import Loan, LoanAutoRepaymentMandate
from app.loans.corrections import _approve_unlinked_debit_application
from app.loans.corrections import (
    _approve_loan_only_repayment_reversal,
    _apply_allocation_reversal,
    _current_schedule_line_for_reversal,
    _loan_only_repayment_link,
    approve_correction,
)
from app.loans.services import (
    _commit_repayment_postings,
    _consume_accrued_penalty,
    _create_or_reuse_repayment_debit,
    _ensure_repayment_postings_complete,
    _installment_is_fully_paid,
    _is_penalty_eligible_installment,
    _is_fully_reversed_loan_only_repayment,
    _loan_is_fully_repaid,
    _reopen_closed_loan_with_balance,
    _penalty_due_with_accruals,
    parse_repayment_waterfall,
    _validate_repayment_two_phase_support,
)


class AutomaticLoanRepaymentTests(unittest.TestCase):
    def test_loan_is_not_fully_repaid_while_interest_or_fees_remain(self):
        self.assertTrue(_loan_is_fully_repaid(
            Decimal("0"), Decimal("0"), Decimal("0")
        ))
        self.assertFalse(_loan_is_fully_repaid(
            Decimal("0"), Decimal("1"), Decimal("0")
        ))
        self.assertFalse(_loan_is_fully_repaid(
            Decimal("0"), Decimal("0"), Decimal("1")
        ))

    def test_closed_loan_reopens_when_outstanding_balance_is_found(self):
        loan = SimpleNamespace(
            status_code="CLOSED",
            closed_at=datetime.utcnow(),
            outstanding_principal=Decimal("0"),
            outstanding_interest=Decimal("5"),
        )

        reopened = _reopen_closed_loan_with_balance(loan, None)

        self.assertTrue(reopened)
        self.assertEqual(loan.status_code, "ACTIVE")
        self.assertIsNone(loan.closed_at)

    def test_repayment_journal_must_be_draft_before_gl_posting(self):
        entry = JournalEntry(status_code="DRAFT")
        set_committed_value(entry, "status_code", "DRAFT")
        entry.status_code = "POSTED"
        entry.posted_at = datetime.utcnow()
        _guard_posted_je_update(None, None, entry)

        invalid_entry = JournalEntry(status_code="POSTED")
        set_committed_value(invalid_entry, "status_code", "POSTED")
        invalid_entry.posted_at = datetime.utcnow()
        with self.assertRaisesRegex(ValueError, "Cannot modify 'posted_at'"):
            _guard_posted_je_update(None, None, invalid_entry)

    def test_repayment_prepares_before_committing_shared_two_phase_session(self):
        events = []
        db = Mock()
        db.twophase = True
        db.prepare.side_effect = lambda: events.append("prepare")
        db.commit.side_effect = lambda: events.append("commit")

        with patch("app.loans.services._validate_repayment_two_phase_support"):
            _commit_repayment_postings(db, db)

        self.assertEqual(events, ["prepare", "commit"])

    def test_repayment_rolls_back_when_two_phase_prepare_fails(self):
        db = Mock()
        db.twophase = True
        db.prepare.side_effect = RuntimeError("prepare failed")

        with patch("app.loans.services._validate_repayment_two_phase_support"):
            with self.assertRaisesRegex(RuntimeError, "prepare failed"):
                _commit_repayment_postings(db, db)

        db.rollback.assert_called_once_with()
        db.commit.assert_not_called()

    def test_repayment_fails_closed_without_two_phase_session(self):
        db = Mock()
        db.twophase = False

        with self.assertRaises(HTTPException) as raised:
            _commit_repayment_postings(db, db)

        self.assertEqual(raised.exception.status_code, 503)
        db.rollback.assert_called_once_with()
        db.prepare.assert_not_called()
        db.commit.assert_not_called()

    def test_repayment_fails_closed_when_postgres_two_phase_is_disabled(self):
        db = Mock()
        db.info = {}
        engine = MagicMock()
        engine.dialect.name = "postgresql"
        connection = MagicMock()
        connection.exec_driver_sql.return_value.scalar.return_value = 0
        engine.connect.return_value.__enter__.return_value = connection
        db.get_bind.return_value = engine

        with self.assertRaises(HTTPException) as raised:
            _validate_repayment_two_phase_support(db)

        self.assertEqual(raised.exception.status_code, 503)
        self.assertIn("max_prepared_transactions", raised.exception.detail)
        self.assertNotIn("repayment_two_phase_support_verified", db.info)

    def test_incomplete_prior_repayment_blocks_another_payment(self):
        loan_id = uuid4()
        repayment = SimpleNamespace(id=uuid4(), amount=Decimal("100"))
        link = SimpleNamespace(
            repayment_id=repayment.id,
            source_debit_transaction_id=uuid4(),
            loan_credit_transaction_id=None,
        )
        loans_db = Mock()
        loans_db.query.side_effect = [
            _QueryStub(all_result=[link]),
            _QueryStub(first_result=repayment),
            _QueryStub(all_result=[]),
            _QueryStub(all_result=[]),
        ]
        cbs_db = Mock()
        cbs_db.query.return_value = _QueryStub(first_result=None)

        with self.assertRaises(HTTPException) as raised:
            _ensure_repayment_postings_complete(loans_db, cbs_db, loan_id)

        self.assertEqual(raised.exception.status_code, 409)
        self.assertIn("Supervisor reconciliation is required", raised.exception.detail)

    def test_fully_reversed_loan_only_repayment_no_longer_blocks_retry(self):
        repayment_id = uuid4()
        allocation_id = uuid4()
        correction_id = uuid4()
        repayment = SimpleNamespace(id=repayment_id, amount=Decimal("100"))
        allocation = SimpleNamespace(
            id=allocation_id,
            principal_paid=Decimal("80"),
            interest_paid=Decimal("20"),
            fees_paid=Decimal("0"),
            penalty_paid=Decimal("0"),
        )
        correction = SimpleNamespace(
            id=correction_id,
            reason="[LOAN_ONLY_REVERSAL] Failed posting",
            amount=Decimal("100"),
        )
        reversal = SimpleNamespace(
            original_allocation_id=allocation_id,
            principal_reversed=Decimal("80"),
            interest_reversed=Decimal("20"),
            fees_reversed=Decimal("0"),
            penalty_reversed=Decimal("0"),
        )
        db = Mock()
        db.query.side_effect = [
            _QueryStub(all_result=[allocation]),
            _QueryStub(all_result=[correction]),
            _QueryStub(all_result=[reversal]),
        ]

        self.assertTrue(_is_fully_reversed_loan_only_repayment(db, repayment))

    def test_partially_reversed_loan_only_repayment_still_blocks_retry(self):
        repayment_id = uuid4()
        allocation_id = uuid4()
        correction_id = uuid4()
        repayment = SimpleNamespace(id=repayment_id, amount=Decimal("100"))
        allocation = SimpleNamespace(
            id=allocation_id,
            principal_paid=Decimal("80"),
            interest_paid=Decimal("20"),
            fees_paid=Decimal("0"),
            penalty_paid=Decimal("0"),
        )
        correction = SimpleNamespace(
            id=correction_id,
            reason="[LOAN_ONLY_REVERSAL] Partial correction",
            amount=Decimal("50"),
        )
        reversal = SimpleNamespace(
            original_allocation_id=allocation_id,
            principal_reversed=Decimal("40"),
            interest_reversed=Decimal("10"),
            fees_reversed=Decimal("0"),
            penalty_reversed=Decimal("0"),
        )
        db = Mock()
        db.query.side_effect = [
            _QueryStub(all_result=[allocation]),
            _QueryStub(all_result=[correction]),
            _QueryStub(all_result=[reversal]),
        ]

        self.assertFalse(_is_fully_reversed_loan_only_repayment(db, repayment))

    def test_loan_only_repayment_requires_both_account_side_rows_to_be_missing(self):
        repayment = SimpleNamespace(id=uuid4())
        link = SimpleNamespace(
            source_debit_transaction_id=uuid4(),
            loan_credit_transaction_id=uuid4(),
        )
        loans_db = Mock()
        loans_db.query.return_value = _QueryStub(first_result=link)
        cbs_db = Mock()
        cbs_db.query.side_effect = [
            _QueryStub(first_result=None),
            _QueryStub(first_result=None),
        ]

        self.assertIs(_loan_only_repayment_link(loans_db, cbs_db, repayment), link)

        cbs_db.query.side_effect = [
            _QueryStub(first_result=None),
            _QueryStub(first_result=object()),
        ]
        self.assertIsNone(_loan_only_repayment_link(loans_db, cbs_db, repayment))

    def test_approved_reversal_targets_matching_installment_on_current_schedule(self):
        source_line = SimpleNamespace(
            id=uuid4(),
            loan_payment_schedule_id=uuid4(),
            installment_number=1,
        )
        current_schedule = SimpleNamespace(id=uuid4())
        current_line = SimpleNamespace(
            id=uuid4(),
            loan_payment_schedule_id=current_schedule.id,
            installment_number=1,
        )
        loans_db = Mock()
        loans_db.query.return_value = _QueryStub(first_result=current_line)

        result = _current_schedule_line_for_reversal(
            loans_db,
            current_schedule,
            source_line,
        )

        self.assertIs(result, current_line)

    def test_allocation_reversal_updates_loan_status_after_flushing_schedule(self):
        loan_id = uuid4()
        current_schedule_id = uuid4()
        source_line = SimpleNamespace(
            id=uuid4(),
            loan_payment_schedule_id=uuid4(),
            installment_number=1,
        )
        current_schedule = SimpleNamespace(id=current_schedule_id)
        current_line = SimpleNamespace(
            id=uuid4(),
            loan_payment_schedule_id=current_schedule_id,
            installment_number=1,
            principal_due=Decimal("100"),
            principal_paid=Decimal("100"),
            interest_due=Decimal("0"),
            interest_paid=Decimal("0"),
            fees_due=Decimal("0"),
            fees_paid=Decimal("0"),
            penalty_due=Decimal("0"),
            penalty_paid=Decimal("0"),
            due_date=date(2026, 11, 25),
            days_past_due=0,
            status_code="PAID",
            paid_at=datetime(2026, 11, 25),
        )
        allocation = SimpleNamespace(
            loan_schedule_line_id=source_line.id,
            principal_reversed=Decimal("100"),
            interest_reversed=Decimal("0"),
            fees_reversed=Decimal("0"),
            penalty_reversed=Decimal("0"),
        )
        overdue_query = _QueryStub()
        loans_db = Mock()
        loans_db.query.side_effect = [
            _QueryStub(all_result=[allocation]),
            _QueryStub(first_result=current_schedule),
            _QueryStub(first_result=source_line),
            _QueryStub(first_result=current_line),
            overdue_query,
        ]
        loans_db.flush.side_effect = lambda: overdue_query.all_result.append(current_line)
        loan = SimpleNamespace(id=loan_id, status_code="ACTIVE")

        _apply_allocation_reversal(
            loans_db,
            SimpleNamespace(id=uuid4()),
            loan,
            update_loan_totals=False,
        )

        loans_db.flush.assert_called_once_with()
        self.assertEqual(current_line.status_code, "OVERDUE")
        self.assertEqual(loan.status_code, "OVERDUE")

    def test_reversing_interest_reopens_closed_loan(self):
        correction = SimpleNamespace(id=uuid4())
        allocation = SimpleNamespace(
            loan_schedule_line_id=None,
            principal_reversed=Decimal("0"),
            interest_reversed=Decimal("10"),
            fees_reversed=Decimal("0"),
            penalty_reversed=Decimal("5"),
        )
        overdue_query = _QueryStub()
        loans_db = Mock()
        loans_db.query.side_effect = [
            _QueryStub(all_result=[allocation]),
            _QueryStub(first_result=None),
            overdue_query,
        ]
        loans_db.flush.side_effect = lambda: None
        loan = SimpleNamespace(
            id=uuid4(),
            status_code="CLOSED",
            closed_at=datetime.utcnow(),
            principal_amount=Decimal("100"),
            total_principal_paid=Decimal("100"),
            total_interest_paid=Decimal("10"),
            total_fees_paid=Decimal("0"),
            total_penalty_paid=Decimal("5"),
            outstanding_principal=Decimal("0"),
            outstanding_interest=Decimal("0"),
            days_past_due=0,
        )

        _apply_allocation_reversal(loans_db, correction, loan)

        self.assertEqual(loan.outstanding_interest, Decimal("15.0000"))
        self.assertEqual(loan.status_code, "ACTIVE")
        self.assertIsNone(loan.closed_at)

    def test_future_partially_paid_installment_does_not_inherit_overdue_penalty(self):
        overdue = SimpleNamespace(
            status_code="PARTIALLY_PAID",
            due_date=date(2026, 11, 25),
        )
        future_partial = SimpleNamespace(
            status_code="PARTIALLY_PAID",
            due_date=date(2026, 12, 25),
        )
        paid = SimpleNamespace(
            status_code="PAID",
            due_date=date(2026, 11, 25),
        )

        self.assertTrue(_is_penalty_eligible_installment(overdue, date(2026, 12, 7)))
        self.assertFalse(_is_penalty_eligible_installment(future_partial, date(2026, 12, 7)))
        self.assertFalse(_is_penalty_eligible_installment(paid, date(2026, 12, 7)))
        self.assertEqual(
            parse_repayment_waterfall("PENALTIES_INTEREST_PRINCIPAL"),
            ["PENALTY", "FEES", "INTEREST", "PRINCIPAL"],
        )
        self.assertEqual(
            _penalty_due_with_accruals(
                Decimal("219.1781"),
                Decimal("831.0500"),
            ),
            Decimal("831.0500"),
        )
        first_due, remaining_accrued = _consume_accrued_penalty(
            Decimal("219.1781"),
            Decimal("831.0500"),
        )
        second_due, remaining_accrued = _consume_accrued_penalty(
            Decimal("0"),
            remaining_accrued,
        )
        self.assertEqual(first_due, Decimal("831.0500"))
        self.assertEqual(second_due, Decimal("0"))
        self.assertEqual(remaining_accrued, Decimal("0"))

    def test_installment_is_not_paid_while_penalty_remains(self):
        installment = SimpleNamespace(
            principal_due=Decimal("100"),
            principal_paid=Decimal("100"),
            interest_due=Decimal("10"),
            interest_paid=Decimal("10"),
            fees_due=Decimal("0"),
            fees_paid=Decimal("0"),
            penalty_due=Decimal("5"),
            penalty_paid=Decimal("0"),
        )

        self.assertFalse(_installment_is_fully_paid(installment))
        installment.penalty_paid = Decimal("5")
        self.assertTrue(_installment_is_fully_paid(installment))

    def test_loan_only_reversal_approves_without_creating_account_transactions(self):
        loan = SimpleNamespace(id=uuid4())
        correction = SimpleNamespace(
            status_code="PROCESSING",
            approved_by=None,
            approved_at=None,
            last_error="previous attempt failed",
        )
        loans_db = Mock()
        approver_id = uuid4()

        with patch(
            "app.loans.corrections._apply_allocation_reversal"
        ) as apply_reversal:
            result = _approve_loan_only_repayment_reversal(
                loans_db,
                loan,
                correction,
                approver_id,
            )

        self.assertIs(result, correction)
        self.assertEqual(correction.status_code, "APPROVED")
        self.assertEqual(correction.approved_by, approver_id)
        self.assertIsNone(correction.last_error)
        apply_reversal.assert_called_once_with(loans_db, correction, loan)
        loans_db.commit.assert_called_once_with()
        loans_db.refresh.assert_called_once_with(correction)

    def test_approving_orphan_correction_uses_no_cash_refund_path(self):
        loan_id = uuid4()
        correction_id = uuid4()
        source_id = uuid4()
        repayment = SimpleNamespace(id=uuid4())
        correction = SimpleNamespace(
            id=correction_id,
            loan_id=loan_id,
            requested_by=uuid4(),
            status_code="PROCESSING",
            repayment_id=repayment.id,
            correction_type_code="REPAYMENT",
            account_transaction_id=source_id,
            institution_id=uuid4(),
            reason="[LOAN_ONLY_REVERSAL] Failed posting",
            amount=Decimal("100"),
        )
        link = SimpleNamespace(source_debit_transaction_id=source_id)
        loan = SimpleNamespace(id=loan_id)
        db = Mock()
        db.twophase = True
        db.query.side_effect = [
            _QueryStub(first_result=correction),
            _QueryStub(first_result=repayment),
            _QueryStub(first_result=None),
        ]
        approver_id = uuid4()

        with patch("app.loans.services._validate_repayment_two_phase_support"), patch(
            "app.loans.corrections._loan_or_404", return_value=loan
        ), patch(
            "app.loans.corrections._make_allocation_plan",
            return_value=[],
        ), patch(
            "app.loans.corrections._loan_only_repayment_link",
            return_value=link,
        ), patch(
            "app.loans.corrections._approve_loan_only_repayment_reversal",
            return_value=correction,
        ) as approve_orphan:
            result = approve_correction(
                db,
                db,
                loan_id,
                correction_id,
                approver_id,
            )

        self.assertIs(result, correction)
        approve_orphan.assert_called_once_with(
            db,
            loan,
            correction,
            approver_id,
        )
        db.commit.assert_not_called()

    def test_existing_debit_is_reused_without_creating_another_account_transaction(self):
        existing_debit = object()

        with patch("app.loans.services.create_transaction") as create_transaction:
            result = _create_or_reuse_repayment_debit(
                Mock(),
                Mock(),
                existing_debit,
            )

        self.assertIs(result, existing_debit)
        create_transaction.assert_not_called()

    def test_approval_applies_original_debit_using_its_value_date(self):
        loan_id = uuid4()
        correction_id = uuid4()
        debit_id = uuid4()
        account_id = uuid4()
        loan_txn_id = uuid4()
        value_date = date(2026, 12, 6)
        loan = SimpleNamespace(id=loan_id)
        correction = SimpleNamespace(
            id=correction_id,
            amount=Decimal("98621.005"),
            currency_code="RWF",
            reason="Duplicate auto repayment",
            status_code="PROCESSING",
            approved_by=None,
            approved_at=None,
            last_error="previous attempt failed",
            loan_account_transaction_id=None,
        )
        source_txn = SimpleNamespace(
            id=debit_id,
            account_id=account_id,
            value_date=value_date,
        )
        repayment = SimpleNamespace(id=uuid4())
        link = SimpleNamespace(loan_credit_transaction_id=loan_txn_id)
        loans_db = Mock()
        loans_db.query.side_effect = [
            _QueryStub(first_result=None),
            _QueryStub(first_result=link),
        ]
        cbs_db = Mock()
        approver_id = uuid4()

        with patch(
            "app.loans.services.repay_loan",
            return_value=repayment,
        ) as repay_loan:
            result = _approve_unlinked_debit_application(
                loans_db,
                cbs_db,
                loan,
                correction,
                source_txn,
                approver_id,
            )

        self.assertIs(result, correction)
        self.assertEqual(correction.status_code, "APPROVED")
        self.assertEqual(correction.loan_account_transaction_id, loan_txn_id)
        self.assertIsNone(correction.last_error)
        repay_loan.assert_called_once()
        self.assertEqual(repay_loan.call_args.kwargs["value_date"], value_date)
        self.assertEqual(
            repay_loan.call_args.kwargs["existing_debit_transaction_id"],
            debit_id,
        )
        self.assertFalse(repay_loan.call_args.kwargs["commit"])

    def test_remaining_due_sums_unpaid_installment_components(self):
        line = SimpleNamespace(
            principal_due=Decimal("1000"),
            principal_paid=Decimal("250"),
            interest_due=Decimal("200"),
            interest_paid=Decimal("50"),
            fees_due=Decimal("10"),
            fees_paid=Decimal("10"),
            penalty_due=Decimal("5"),
            penalty_paid=Decimal("0"),
        )

        self.assertEqual(_remaining_installment_amount(line), Decimal("905.0000"))

    def test_due_obligations_sort_oldest_date_then_loan_then_installment(self):
        later = (date(2026, 12, 6), "LN-001", 1)
        same_date_higher_loan_number = (date(2026, 12, 5), "LN-002", 1)
        same_date_lower_loan_number = (date(2026, 12, 5), "LN-001", 2)

        self.assertEqual(
            _sort_due_obligations(
                [later, same_date_higher_loan_number, same_date_lower_loan_number]
            ),
            [same_date_lower_loan_number, same_date_higher_loan_number, later],
        )

    def test_partial_collection_is_capped_at_available_balance(self):
        self.assertEqual(
            _mandated_payment_amount(Decimal("100"), Decimal("30.50")),
            Decimal("30.5000"),
        )
        self.assertEqual(
            _mandated_payment_amount(Decimal("25"), Decimal("30")),
            Decimal("25.0000"),
        )

    def test_eod_auto_collection_bypasses_only_its_own_transaction_lock(self):
        institution_id = uuid4()
        eod_run_id = uuid4()
        repayment_db = MagicMock()
        repayment_db.info = {}
        repayment_db.__enter__.return_value = repayment_db
        mandate = SimpleNamespace(id=uuid4(), currency_code="RWF", client_id=uuid4())
        repayment_db.query.return_value.filter.return_value.order_by.return_value.all.return_value = [mandate]

        def collect_repayment(*_args, **_kwargs):
            self.assertEqual(
                repayment_db.info[_EOD_TRANSACTION_CONTEXT_KEY],
                (institution_id, eod_run_id),
            )
            enforce_eod_transaction_guard(repayment_db, institution_id)
            return []

        with patch("app.loans.policies.CrossServiceSessionLocal", return_value=repayment_db), patch(
            "app.loans.services._validate_repayment_two_phase_support"
        ), patch(
            "app.loans.policies._collect_mandated_due_installments",
            side_effect=collect_repayment,
        ):
            result = auto_collect_due_loan_repayments(
                institution_id,
                date(2026, 12, 10),
                eod_run_id=eod_run_id,
            )

        self.assertEqual(result, [])
        self.assertNotIn(_EOD_TRANSACTION_CONTEXT_KEY, repayment_db.info)

        with patch(
            "app.eod.services.get_business_date",
            return_value=SimpleNamespace(status_code="EOD_RUNNING"),
        ):
            with self.assertRaises(HTTPException) as raised:
                enforce_eod_transaction_guard(repayment_db, institution_id)

        self.assertEqual(raised.exception.status_code, 409)

    def test_authorizing_mandate_immediately_checks_existing_balance_for_overdue_loans(self):
        client_id = uuid4()
        institution_id = uuid4()
        account_id = uuid4()
        staff_id = uuid4()
        loan = SimpleNamespace(
            institution_id=institution_id,
            currency_code="RWF",
        )
        account = SimpleNamespace(
            id=account_id,
            institution_id=institution_id,
            account_type_code="CURRENT",
            status_code="ACTIVE",
            client_id=client_id,
            currency_code="RWF",
        )
        mandate = SimpleNamespace(
            id=uuid4(),
            status_code="REVOKED",
            funding_account_id=account_id,
            revoked_by=None,
            revoked_at=None,
        )
        db = Mock()
        db.twophase = True
        commit_happened = []
        db.commit.side_effect = lambda: commit_happened.append(True)
        db.query.side_effect = lambda model: _QueryStub(
            all_result=[loan] if model is Loan else None,
            first_result=account if model is Account else (
                mandate if model is LoanAutoRepaymentMandate else None
            ),
        )

        with patch("app.loans.services._validate_repayment_two_phase_support"), patch(
            "app.loans.policies.auto_recover_overdue_loans_on_deposit"
        ) as collect_overdue:
            result = set_auto_repayment_mandate(
                db,
                db,
                client_id,
                account_id,
                "signed-consent-123",
                staff_id,
                institution_id=institution_id,
            )

        self.assertIs(result, mandate)
        self.assertEqual(commit_happened, [True])
        collect_overdue.assert_called_once_with(
            db,
            account,
            current_user_id=staff_id,
        )

class _QueryStub:
    def __init__(self, all_result=None, first_result=None):
        self.all_result = all_result or []
        self.first_result = first_result

    def filter(self, *args, **kwargs):
        return self

    def join(self, *args, **kwargs):
        return self

    def with_for_update(self):
        return self

    def all(self):
        return self.all_result

    def first(self):
        return self.first_result


if __name__ == "__main__":
    unittest.main()
