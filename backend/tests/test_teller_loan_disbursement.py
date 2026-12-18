import unittest
from datetime import datetime
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

from fastapi import HTTPException

from app.loans import schemas, services
from app.loans import models as loan_models
from app.account.models import AccountProduct
from app.transactions.models import Transaction
from app.teller.models import TellerDrawer, TellerSession, TellerTransaction
from app.teller import services as teller_services
from app.teller.schemas import TellerTransactionRequestReversal
from app.gl.models import ChartOfAccount, JournalEntry, JournalEntryLine
from app.gl import services as gl_services


def _query_result(value):
    query = MagicMock()
    query.filter.return_value = query
    query.with_for_update.return_value = query
    query.first.return_value = value
    return query


def _all_query_result(values):
    query = MagicMock()
    query.filter.return_value = query
    query.with_for_update.return_value = query
    query.all.return_value = values
    query.first.return_value = values[0] if values else None
    query.count.return_value = len(values)
    return query


class LoanOfficerDisbursementTests(unittest.TestCase):
    def test_account_disbursement_requires_shared_two_phase_session(self):
        db = MagicMock()
        db.twophase = False

        with self.assertRaises(HTTPException) as error:
            services.execute_approved_loan_disbursement(
                db,
                db,
                uuid4(),
                schemas.LoanDisbursementCreate(amount=Decimal("100")),
                uuid4(),
            )

        self.assertEqual(error.exception.status_code, 503)
        db.query.assert_not_called()

    def test_disbursement_account_must_belong_to_borrower(self):
        borrower_id = uuid4()
        loan = SimpleNamespace(
            client_id=borrower_id,
            institution_id=uuid4(),
            currency_code="RWF",
        )
        account = SimpleNamespace(
            client_id=uuid4(),
            institution_id=loan.institution_id,
            account_type_code="CURRENT",
            status_code="ACTIVE",
            currency_code="RWF",
        )
        db = MagicMock()
        db.query.return_value = _query_result(account)

        with self.assertRaises(HTTPException) as error:
            services._validate_loan_disbursement_account(db, loan, uuid4())

        self.assertEqual(error.exception.status_code, 403)

    def test_account_disbursement_requires_configured_product_funding_gl(self):
        db = MagicMock()

        with self.assertRaises(HTTPException) as error:
            services._validate_configured_product_funding_gl(
                db,
                uuid4(),
                "RWF",
                None,
                "Working Capital",
            )

        self.assertEqual(error.exception.status_code, 400)
        db.query.assert_not_called()

    def test_product_funding_gl_must_have_sufficient_available_balance(self):
        institution_id = uuid4()
        funding_gl = SimpleNamespace(
            id=uuid4(),
            institution_id=institution_id,
            is_active=True,
            is_postable=True,
            account_category_code="ASSET",
            currency_code="RWF",
            code="1010",
            name="Cash and Cash Equivalents",
        )
        loan = SimpleNamespace(
            institution_id=institution_id,
            currency_code="RWF",
        )
        product = SimpleNamespace(
            funding_gl_account_id=funding_gl.id,
            name="Working Capital",
        )
        db = MagicMock()
        db.query.return_value = _query_result(funding_gl)

        with patch(
            "app.gl.services.get_gl_account_balance",
            return_value=Decimal("99999"),
        ):
            with self.assertRaises(HTTPException) as error:
                services._validate_account_loan_funding_source(
                    db,
                    db,
                    loan,
                    product,
                    Decimal("100000"),
                )

        self.assertEqual(error.exception.status_code, 400)
        self.assertIn("insufficient balance", error.exception.detail)

    def test_approved_application_can_be_executed_by_another_supervisor(self):
        loan_id = uuid4()
        officer_id = uuid4()
        executor_id = uuid4()
        account_id = uuid4()
        institution_id = uuid4()
        loan = SimpleNamespace(
            id=loan_id,
            institution_id=institution_id,
            loan_application_id=uuid4(),
            loan_officer_id=officer_id,
            created_by=executor_id,
            principal_amount=Decimal("100000"),
            status_code="PENDING",
        )
        application = SimpleNamespace(
            status_code="APPROVED",
            loan_officer_id=officer_id,
            created_by=officer_id,
        )
        account = SimpleNamespace(
            id=account_id,
            client_id=uuid4(),
            institution_id=institution_id,
            account_type_code="CURRENT",
            status_code="ACTIVE",
            currency_code="RWF",
        )
        loan.client_id = account.client_id
        loan.currency_code = "RWF"
        db = MagicMock()
        db.twophase = True
        db.query.side_effect = [
            _query_result(loan),
            _query_result(None),
            _query_result(application),
        ]
        db.query.return_value = _query_result(account)

        with patch("app.loans.services._validate_loan_disbursement_account", return_value=account), patch(
            "app.loans.services._disburse_loan_with_cbs",
            return_value=SimpleNamespace(id=uuid4()),
        ) as post:
            result = services.execute_approved_loan_disbursement(
                db,
                db,
                loan_id,
                schemas.LoanDisbursementCreate(
                    amount=Decimal("100000"),
                    disbursement_account_id=account_id,
                ),
                executor_id,
                institution_id=institution_id,
            )

        self.assertIsNotNone(result)
        self.assertEqual(post.call_args.kwargs["payload"].disbursed_by, executor_id)
        self.assertIs(post.call_args.kwargs["db"], db)
        self.assertIs(post.call_args.kwargs["cbs"], db)

    def test_loan_initiator_cannot_execute_disbursement(self):
        officer_id = uuid4()
        loan = SimpleNamespace(
            id=uuid4(),
            institution_id=uuid4(),
            loan_application_id=None,
            loan_officer_id=officer_id,
            created_by=officer_id,
            principal_amount=Decimal("100000"),
            status_code="PENDING",
        )
        db = MagicMock()
        db.twophase = True
        db.query.side_effect = [
            _query_result(loan),
            _query_result(None),
        ]

        with patch("app.loans.services._disburse_loan_with_cbs") as post:
            with self.assertRaises(HTTPException) as error:
                services.execute_approved_loan_disbursement(
                    db,
                    db,
                    loan.id,
                    schemas.LoanDisbursementCreate(amount=Decimal("100000")),
                    officer_id,
                )

        self.assertEqual(error.exception.status_code, 403)
        post.assert_not_called()

    def test_unapproved_application_cannot_be_disbursed(self):
        loan = SimpleNamespace(
            id=uuid4(),
            institution_id=uuid4(),
            loan_application_id=uuid4(),
            loan_officer_id=uuid4(),
            created_by=uuid4(),
            principal_amount=Decimal("100000"),
            status_code="PENDING",
        )
        application = SimpleNamespace(status_code="SUBMITTED")
        db = MagicMock()
        db.twophase = True
        db.query.side_effect = [
            _query_result(loan),
            _query_result(None),
            _query_result(application),
        ]

        with self.assertRaises(HTTPException) as error:
            services.execute_approved_loan_disbursement(
                db,
                db,
                loan.id,
                schemas.LoanDisbursementCreate(amount=Decimal("100000")),
                uuid4(),
            )

        self.assertEqual(error.exception.status_code, 409)


class TellerLoanDisbursementTests(unittest.TestCase):
    def test_teller_journal_number_fits_database_limit_and_is_unique(self):
        first_id = uuid4()
        second_id = uuid4()

        first_number = gl_services._teller_journal_entry_number(first_id)
        second_number = gl_services._teller_journal_entry_number(second_id)

        self.assertLessEqual(len(first_number), 30)
        self.assertTrue(first_number.startswith("JE-TLR-"))
        self.assertNotEqual(first_number, second_number)

    def test_generic_gl_reconciliation_skips_loan_disbursement_teller_transactions(self):
        funding = SimpleNamespace(transaction_type="LOAN_DISBURSEMENT_FUNDING")
        payout = SimpleNamespace(transaction_type="LOAN_DISBURSEMENT")
        deposit = SimpleNamespace(transaction_type="CASH_DEPOSIT")

        self.assertEqual(
            gl_services._teller_transactions_needing_generic_gl_entries(
                [
                    funding,
                    payout,
                    SimpleNamespace(transaction_type="LOAN_DISB_REV_CASH_IN"),
                    SimpleNamespace(transaction_type="LOAN_DISB_REV_FUND"),
                    SimpleNamespace(transaction_type="LOAN_DISB_CASA_CREDIT"),
                    deposit,
                ]
            ),
            [deposit],
        )

    def test_loan_cash_reversal_request_requires_full_cash_confirmation(self):
        for amount, confirmed in (
            (Decimal("98000"), False),
            (Decimal("97999"), True),
        ):
            payout = SimpleNamespace(
                id=uuid4(),
                transaction_type="LOAN_DISBURSEMENT",
                direction="OUT",
                amount=Decimal("98000"),
                status="COMPLETED",
                reversal_status=None,
            )
            db = MagicMock()
            db.query.return_value = _query_result(payout)
            payload = TellerTransactionRequestReversal(
                reason="Cash returned",
                cash_returned_amount=amount,
                cash_return_confirmed=confirmed,
            )

            with self.subTest(amount=amount, confirmed=confirmed):
                with patch("app.teller.services.ensure_teller_columns"):
                    with self.assertRaises(HTTPException) as error:
                        teller_services.request_reversal(
                            db,
                            payout.id,
                            payload,
                            SimpleNamespace(id=uuid4()),
                        )

                self.assertEqual(error.exception.status_code, 400)
                db.commit.assert_not_called()

    def test_loan_cash_reversal_requires_independent_supervisor(self):
        supervisor_id = uuid4()
        payout = SimpleNamespace(
            id=uuid4(),
            transaction_type="LOAN_DISBURSEMENT",
            direction="OUT",
            amount=Decimal("98000"),
            status="COMPLETED",
            reversal_status="PENDING_APPROVAL",
            reversal_requested_by=supervisor_id,
            reversal_cash_returned_amount=Decimal("98000"),
            reversal_cash_return_confirmed=True,
        )
        db = MagicMock()

        with self.assertRaises(HTTPException) as error:
            services.reverse_teller_cash_loan_disbursement(
                db,
                payout,
                supervisor_id,
            )

        self.assertEqual(error.exception.status_code, 403)
        db.query.assert_not_called()

    def test_loan_reversal_approval_does_not_commit_when_posting_fails(self):
        supervisor = SimpleNamespace(id=uuid4())
        payout = SimpleNamespace(
            id=uuid4(),
            transaction_type="LOAN_DISBURSEMENT",
            status="COMPLETED",
            reversal_status="PENDING_APPROVAL",
            reversal_requested_by=uuid4(),
            reversal_reason="Cash returned in full",
        )
        db = MagicMock()
        db.query.return_value = _query_result(payout)

        with patch("app.teller.services.ensure_teller_columns"), patch(
            "app.auth.core.is_admin_or_supervisor",
            return_value=True,
        ), patch(
            "app.loans.services.reverse_teller_cash_loan_disbursement",
            side_effect=RuntimeError("posting failed"),
        ):
            with self.assertRaisesRegex(RuntimeError, "posting failed"):
                teller_services.approve_reversal(
                    db,
                    payout.id,
                    current_user=supervisor,
                )

        db.commit.assert_not_called()

    def test_generic_teller_reverse_cannot_partially_reverse_loan_cash_payout(self):
        payout = SimpleNamespace(
            id=uuid4(),
            transaction_type="LOAN_DISBURSEMENT",
            status="COMPLETED",
        )
        db = MagicMock()
        db.query.return_value = _query_result(payout)

        with self.assertRaises(HTTPException) as error:
            teller_services.reverse_transaction(db, payout.id)

        self.assertEqual(error.exception.status_code, 409)
        db.commit.assert_not_called()

    def test_approved_loan_cash_reversal_cancels_loan_and_restores_funding(self):
        from app.account.models import Account, AccountBalance
        from app.transactions.models import TransactionReversal

        institution_id = uuid4()
        branch_id = uuid4()
        client_id = uuid4()
        source_gl_account_id = uuid4()
        loan_id = uuid4()
        loan_account_id = uuid4()
        drawer_gl_id = uuid4()
        portfolio_gl_id = uuid4()
        request_id = uuid4()
        payout_id = uuid4()
        funding_teller_id = uuid4()
        transaction_id = uuid4()
        session_id = uuid4()
        drawer_id = uuid4()
        maker_id = uuid4()
        supervisor_id = uuid4()
        amount = Decimal("100000")
        fee = Decimal("2000")
        cash_amount = amount - fee

        payout = SimpleNamespace(
            id=payout_id,
            transaction_type="LOAN_DISBURSEMENT",
            direction="OUT",
            amount=cash_amount,
            currency_code="RWF",
            status="COMPLETED",
            reference_number=f"LNDSB-{request_id.hex.upper()}",
            session_id=session_id,
            drawer_id=drawer_id,
            client_id=client_id,
            account_id=loan_account_id,
            transaction_id=transaction_id,
            reversal_status="PENDING_APPROVAL",
            reversal_requested_by=maker_id,
            reversal_requested_at=datetime.utcnow(),
            reversal_reason="Customer returned full cash",
            reversal_cash_returned_amount=cash_amount,
            reversal_cash_return_confirmed=True,
        )
        funding_teller = SimpleNamespace(
            id=funding_teller_id,
            reference_number=f"LNDSB-FUND-{request_id.hex.upper()}",
            transaction_type="LOAN_DISBURSEMENT_FUNDING",
            direction="IN",
            amount=cash_amount,
            currency_code="RWF",
            status="COMPLETED",
            session_id=session_id,
            drawer_id=drawer_id,
        )
        disbursement = SimpleNamespace(
            id=uuid4(),
            loan_id=loan_id,
            disbursement_request_id=request_id,
            teller_transaction_id=payout_id,
            transaction_id=transaction_id,
            amount=amount,
            fee_amount=fee,
            source_gl_account_id=source_gl_account_id,
        )
        loan = SimpleNamespace(
            id=loan_id,
            institution_id=institution_id,
            branch_id=branch_id,
            client_id=client_id,
            loan_number="LN-REV-1",
            currency_code="RWF",
            account_id=loan_account_id,
            status_code="ACTIVE",
            total_principal_paid=Decimal("0"),
            total_interest_paid=Decimal("0"),
            total_penalty_paid=Decimal("0"),
            total_fees_paid=fee,
            outstanding_principal=amount,
            outstanding_interest=Decimal("1000"),
            closed_at=None,
        )
        request = SimpleNamespace(
            id=request_id,
            status_code="APPROVED",
            requested_by=maker_id,
            teller_session_id=session_id,
            teller_drawer_id=drawer_id,
            amount=amount,
            fee_amount=fee,
        )
        schedule = SimpleNamespace(id=uuid4(), is_current=True, notes=None)
        schedule_line = SimpleNamespace(
            loan_payment_schedule_id=schedule.id,
            principal_paid=Decimal("0"),
            interest_paid=Decimal("0"),
            fees_paid=Decimal("0"),
            penalty_paid=Decimal("0"),
            status_code="PENDING",
        )
        loan_account = SimpleNamespace(
            id=loan_account_id,
            account_type_code="LOAN",
            status_code="ACTIVE",
            gl_account_id=portfolio_gl_id,
            closed_date=None,
        )
        balance = SimpleNamespace(
            account_id=loan_account_id,
            ledger_balance=-amount,
            available_balance=-amount,
        )
        drawer_gl = SimpleNamespace(
            id=drawer_gl_id,
            account_category_code="ASSET",
            is_active=True,
            is_postable=True,
        )
        funding_gl = SimpleNamespace(
            id=source_gl_account_id,
            account_category_code="ASSET",
            is_active=True,
            is_postable=True,
        )
        original_transaction = SimpleNamespace(
            id=transaction_id,
            account_id=loan_account_id,
            status_code="POSTED",
            direction_code="DEBIT",
            amount=amount,
            institution_id=institution_id,
            branch_id=branch_id,
            currency_code="RWF",
        )
        teller_session = SimpleNamespace(
            id=session_id,
            drawer_id=drawer_id,
            teller_user_id=maker_id,
            branch_id=branch_id,
            status="OPEN",
            total_cash_in=cash_amount,
            total_cash_out=cash_amount,
            transaction_count=2,
        )
        drawer = SimpleNamespace(
            id=drawer_id,
            institution_id=institution_id,
            branch_id=branch_id,
            currency_code="RWF",
            code="TELLER-01",
            status="OPEN",
            is_active=True,
            gl_account_id=drawer_gl_id,
            balance=Decimal("0"),
        )
        main_entry = SimpleNamespace(
            id=uuid4(),
            institution_id=institution_id,
            branch_id=branch_id,
            transaction_id=None,
            entry_number="JE-LD-1",
            description="Loan Disbursement LN-REV-1 - Cash Loan",
            status_code="POSTED",
            currency_code="RWF",
            is_reversal=False,
            reversal_of=None,
        )
        funding_entry = SimpleNamespace(
            id=uuid4(),
            institution_id=institution_id,
            branch_id=branch_id,
            transaction_id=None,
            entry_number="JE-LDF-1",
            description="Loan Product Funding to Teller Drawer - LN-REV-1",
            status_code="POSTED",
            currency_code="RWF",
            is_reversal=False,
            reversal_of=None,
        )
        journal_lines = [
            SimpleNamespace(
                id=uuid4(),
                journal_entry_id=main_entry.id,
                gl_account_id=portfolio_gl_id,
                line_number=1,
                debit_amount=amount,
                credit_amount=Decimal("0"),
                narrative="Loan portfolio",
            ),
            SimpleNamespace(
                id=uuid4(),
                journal_entry_id=main_entry.id,
                gl_account_id=drawer_gl_id,
                line_number=2,
                debit_amount=Decimal("0"),
                credit_amount=cash_amount,
                narrative="Drawer cash",
            ),
            SimpleNamespace(
                id=uuid4(),
                journal_entry_id=main_entry.id,
                gl_account_id=uuid4(),
                line_number=3,
                debit_amount=Decimal("0"),
                credit_amount=fee,
                narrative="Fee income",
            ),
            SimpleNamespace(
                id=uuid4(),
                journal_entry_id=funding_entry.id,
                gl_account_id=drawer_gl_id,
                line_number=1,
                debit_amount=cash_amount,
                credit_amount=Decimal("0"),
                narrative="Drawer funding",
            ),
            SimpleNamespace(
                id=uuid4(),
                journal_entry_id=funding_entry.id,
                gl_account_id=source_gl_account_id,
                line_number=2,
                debit_amount=Decimal("0"),
                credit_amount=cash_amount,
                narrative="Funding source",
            ),
        ]

        queries = {
            loan_models.LoanDisbursement: [
                _all_query_result([disbursement]),
                _all_query_result([disbursement]),
            ],
            loan_models.Loan: [_query_result(loan)],
            loan_models.LoanDisbursementRequest: [_query_result(request)],
            loan_models.LoanRepayment: [_query_result(None)],
            loan_models.LoanPaymentSchedule: [_all_query_result([schedule])],
            loan_models.LoanScheduleLine: [_all_query_result([schedule_line])],
            Account: [_query_result(loan_account)],
            AccountBalance: [_query_result(balance)],
            ChartOfAccount: [_query_result(drawer_gl), _query_result(funding_gl)],
            Transaction: [_all_query_result([original_transaction]), _query_result(None)],
            TransactionReversal: [_query_result(None)],
            TellerTransaction: [_query_result(funding_teller), _query_result(None)],
            TellerSession: [_query_result(teller_session)],
            TellerDrawer: [_query_result(drawer)],
            JournalEntry: [_all_query_result([main_entry, funding_entry]), _query_result(None)],
            JournalEntryLine: [_all_query_result(journal_lines)],
        }
        db = MagicMock()

        def query_model(model):
            model = getattr(model, "class_", model)
            return queries[model].pop(0)

        db.query.side_effect = query_model
        added = []

        def capture_add(item):
            if getattr(item, "id", None) is None:
                item.id = uuid4()
            added.append(item)

        db.add.side_effect = capture_add

        def apply_balance(_db, account_id, direction, value, _transaction_id):
            self.assertEqual(account_id, loan_account_id)
            if direction == "CREDIT":
                balance.ledger_balance += value
                balance.available_balance += value

        def post_entry(_db, entry):
            entry.status_code = "POSTED"
            entry.posted_at = datetime.utcnow()

        with patch("app.transactions.services._apply_balance_update", side_effect=apply_balance), patch(
            "app.gl.services._post_lines_to_general_ledger", side_effect=post_entry
        ):
            result = services.reverse_teller_cash_loan_disbursement(
                db,
                payout,
                supervisor_id,
                "Cash count verified",
            )

        self.assertIs(result, payout)
        self.assertEqual(loan.status_code, "CANCELLED")
        self.assertEqual(loan.outstanding_principal, Decimal("0"))
        self.assertEqual(loan.outstanding_interest, Decimal("0"))
        self.assertEqual(loan.total_fees_paid, Decimal("0"))
        self.assertEqual(loan.closed_at is not None, True)
        self.assertEqual(loan_account.status_code, "2")
        self.assertEqual(loan_account.closed_by, supervisor_id)
        self.assertEqual(balance.ledger_balance, Decimal("0"))
        self.assertEqual(original_transaction.status_code, "REVERSED")
        self.assertEqual(main_entry.status_code, "REVERSED")
        self.assertEqual(funding_entry.status_code, "REVERSED")
        self.assertEqual(payout.status, "REVERSED")
        self.assertEqual(funding_teller.status, "REVERSED")
        self.assertEqual(teller_session.total_cash_in, cash_amount * 2)
        self.assertEqual(teller_session.total_cash_out, cash_amount * 2)
        self.assertEqual(teller_session.transaction_count, 4)
        self.assertEqual(drawer.balance, Decimal("0"))
        self.assertEqual(schedule.is_current, False)
        self.assertEqual(schedule_line.status_code, "CANCELLED")
        self.assertEqual(db.commit.call_count, 0)
        reversal_transaction = next(
            item for item in added
            if isinstance(item, Transaction) and item.transaction_type_code == "LOAN_DISBURSEMENT_REVERSAL"
        )
        self.assertEqual(reversal_transaction.account_id, loan_account_id)
        self.assertEqual(reversal_transaction.amount, amount)
        self.assertEqual(reversal_transaction.direction_code, "CREDIT")
        transaction_reversal = next(item for item in added if isinstance(item, TransactionReversal))
        self.assertEqual(transaction_reversal.original_transaction_id, original_transaction.id)
        self.assertEqual(transaction_reversal.reversal_transaction_id, reversal_transaction.id)
        self.assertEqual(transaction_reversal.reversed_by, supervisor_id)
        reversal_entries = [
            item for item in added
            if isinstance(item, JournalEntry) and item.is_reversal
        ]
        self.assertEqual(len(reversal_entries), 2)
        self.assertTrue(all(item.status_code == "POSTED" for item in reversal_entries))
        self.assertTrue(all(len(item.entry_number) <= 30 for item in reversal_entries))
        for entry in reversal_entries:
            lines = [
                item for item in added
                if isinstance(item, JournalEntryLine) and item.journal_entry_id == entry.id
            ]
            self.assertEqual(
                sum((item.debit_amount for item in lines), Decimal("0")),
                sum((item.credit_amount for item in lines), Decimal("0")),
            )
        reversal_teller_rows = [
            item for item in added
            if isinstance(item, TellerTransaction)
        ]
        self.assertEqual(
            {(item.transaction_type, item.direction) for item in reversal_teller_rows},
            {("LOAN_DISB_REV_CASH_IN", "IN"), ("LOAN_DISB_REV_FUND", "OUT")},
        )

    def test_request_stays_pending_without_posting_cash_or_gl(self):
        institution_id = uuid4()
        branch_id = uuid4()
        teller_id = uuid4()
        loan = SimpleNamespace(
            id=uuid4(),
            status_code="PENDING",
            institution_id=institution_id,
            branch_id=branch_id,
            currency_code="RWF",
            principal_amount=Decimal("100000"),
            loan_application_id=None,
            loan_number="LN-100",
            client_id=uuid4(),
        )
        teller_session = SimpleNamespace(
            id=uuid4(),
            drawer_id=uuid4(),
            teller_user_id=teller_id,
            branch_id=branch_id,
            currency_code="RWF",
            status="OPEN",
        )
        drawer = SimpleNamespace(
            id=teller_session.drawer_id,
            institution_id=institution_id,
            branch_id=branch_id,
            currency_code="RWF",
            is_active=True,
            status="OPEN",
        )
        loans_db = MagicMock()
        loans_db.query.side_effect = [
            _query_result(loan),
            _query_result(None),
            _query_result(None),
        ]
        cbs_db = MagicMock()
        cbs_db.query.side_effect = [_query_result(teller_session), _query_result(drawer)]

        with patch("app.loans.services.enforce_eod_transaction_guard"), patch(
            "app.teller.services._verify_counter_pin"
        ), patch("app.loans.services.create_transaction") as create_transaction:
            request = services.create_teller_cash_disbursement_request(
                loans_db,
                cbs_db,
                loan.id,
                schemas.LoanCashDisbursementRequestCreate(
                    teller_session_id=teller_session.id,
                    fee_amount=Decimal("2000"),
                    counter_pin="1234",
                ),
                SimpleNamespace(id=teller_id),
            )

        self.assertEqual(request.status_code, "PENDING_APPROVAL")
        self.assertEqual(request.amount, Decimal("100000"))
        self.assertEqual(request.fee_amount, Decimal("2000"))
        self.assertEqual(request.net_disbursed_amount, Decimal("98000"))
        loans_db.commit.assert_called_once()
        cbs_db.commit.assert_not_called()
        create_transaction.assert_not_called()

    def test_requesting_teller_cannot_approve_or_reject_own_request(self):
        teller_id = uuid4()
        request = SimpleNamespace(
            id=uuid4(),
            requested_by=teller_id,
            status_code="PENDING_APPROVAL",
        )
        loans_db = MagicMock()
        loans_db.query.return_value = _query_result(request)

        with self.assertRaises(HTTPException) as approval_error:
            services.approve_teller_cash_disbursement_request(
                loans_db,
                MagicMock(),
                request.id,
                teller_id,
            )
        self.assertEqual(approval_error.exception.status_code, 403)

        with self.assertRaises(HTTPException) as rejection_error:
            services.reject_teller_cash_disbursement_request(
                loans_db,
                request.id,
                teller_id,
                "Not eligible",
            )
        self.assertEqual(rejection_error.exception.status_code, 403)
        loans_db.commit.assert_not_called()

        confirm_request = SimpleNamespace(
            id=uuid4(),
            requested_by=teller_id,
            status_code="AWAITING_TELLER_CONFIRMATION",
            loan=SimpleNamespace(institution_id=uuid4()),
        )
        loans_db.query.return_value = _query_result(confirm_request)
        with self.assertRaises(HTTPException) as confirmation_error:
            services.confirm_teller_cash_disbursement_funding(
                loans_db,
                MagicMock(),
                confirm_request.id,
                uuid4(),
            )
        self.assertEqual(confirmation_error.exception.status_code, 403)
        loans_db.commit.assert_not_called()

    def test_failed_request_can_retry_only_when_no_cash_transaction_exists(self):
        teller_id = uuid4()
        supervisor_id = uuid4()
        request = SimpleNamespace(
            id=uuid4(),
            loan_id=uuid4(),
            teller_session_id=uuid4(),
            teller_drawer_id=uuid4(),
            requested_by=teller_id,
            amount=Decimal("100000"),
            fee_amount=Decimal("0"),
            notes="Cash payout",
            status_code="FAILED",
            loan=SimpleNamespace(
                loan_product_id=uuid4(),
                loan_number="LN-RETRY",
                client_id=uuid4(),
                institution_id=uuid4(),
                currency_code="RWF",
            ),
        )
        loans_db = MagicMock()
        loans_db.query.return_value = _query_result(request)
        cbs_db = MagicMock()
        cbs_db.query.return_value = _query_result(None)

        funding_gl = SimpleNamespace(id=uuid4())
        with patch("app.loans.services._validate_teller_loan_funding_source", return_value=funding_gl), patch(
            "app.loans.services._disburse_loan_with_cbs"
        ) as post:
            result = services.approve_teller_cash_disbursement_request(
                loans_db,
                cbs_db,
                request.id,
                supervisor_id,
            )

        self.assertEqual(result.status_code, "AWAITING_TELLER_CONFIRMATION")
        self.assertEqual(result.approved_by, supervisor_id)
        post.assert_not_called()
        self.assertIsNone(request.last_error)

    def test_failed_request_with_existing_teller_transaction_cannot_retry(self):
        request = SimpleNamespace(
            id=uuid4(),
            requested_by=uuid4(),
            status_code="FAILED",
            loan=SimpleNamespace(institution_id=uuid4()),
        )
        loans_db = MagicMock()
        loans_db.query.return_value = _query_result(request)
        cbs_db = MagicMock()
        cbs_db.query.return_value = _query_result(SimpleNamespace(id=uuid4()))

        with patch("app.loans.services._disburse_loan_with_cbs") as post:
            with self.assertRaises(HTTPException) as error:
                services.approve_teller_cash_disbursement_request(
                    loans_db,
                    cbs_db,
                    request.id,
                    uuid4(),
                )

        self.assertEqual(error.exception.status_code, 409)
        loans_db.commit.assert_not_called()
        post.assert_not_called()

    def test_funding_source_uses_product_funding_gl_and_checks_its_available_balance(self):
        funding_gl_id = uuid4()
        loan = SimpleNamespace(
            id=uuid4(),
            loan_product_id=uuid4(),
            institution_id=uuid4(),
            currency_code="RWF",
        )
        funding_gl = SimpleNamespace(
            id=funding_gl_id,
            institution_id=loan.institution_id,
            is_active=True,
            is_postable=True,
            account_category_code="ASSET",
            currency_code="RWF",
            code="1010",
            name="Loan Product Funding",
        )
        drawer = SimpleNamespace(gl_account_id=uuid4())
        loans_db = MagicMock()
        cbs_db = MagicMock()
        cbs_db.query.side_effect = lambda model: _query_result(
            funding_gl if model is ChartOfAccount else drawer
        )
        product = SimpleNamespace(
            id=loan.loan_product_id,
            name="Cash Loan",
            funding_gl_account_id=funding_gl_id,
        )

        with patch("app.loans.services.get_loan_product", return_value=product), patch(
            "app.gl.services.get_gl_account_balance",
            return_value=Decimal("9800000"),
        ) as get_balance:
            result = services._validate_teller_loan_funding_source(
                loans_db,
                cbs_db,
                loan,
                uuid4(),
                Decimal("9800000"),
            )

        self.assertIs(result, funding_gl)
        get_balance.assert_called_once_with(cbs_db, funding_gl_id)

        with patch("app.loans.services.get_loan_product", return_value=product), patch(
            "app.gl.services.get_gl_account_balance",
            return_value=Decimal("0"),
        ):
            with self.assertRaises(HTTPException) as error:
                services._validate_teller_loan_funding_source(
                    loans_db,
                    cbs_db,
                    loan,
                    uuid4(),
                    Decimal("9800000"),
                )
        self.assertEqual(error.exception.status_code, 400)
        self.assertIn("Loan product Funding GL", error.exception.detail)

    def test_failed_posting_persists_request_reference_in_error(self):
        teller_id = uuid4()
        request = SimpleNamespace(
            id=uuid4(),
            loan_id=uuid4(),
            teller_session_id=uuid4(),
            requested_by=teller_id,
            approved_by=uuid4(),
            amount=Decimal("100000"),
            fee_amount=Decimal("0"),
            notes=None,
            status_code="AWAITING_TELLER_CONFIRMATION",
            loan=SimpleNamespace(institution_id=uuid4()),
        )
        loans_db = MagicMock()
        loans_db.query.side_effect = [
            _query_result(request),
            _query_result(request),
        ]
        cbs_db = MagicMock()
        cbs_db.query.return_value = _query_result(None)

        with patch(
            "app.loans.services._disburse_loan_with_cbs",
            side_effect=RuntimeError("internal detail"),
        ):
            with self.assertRaises(HTTPException) as error:
                services.confirm_teller_cash_disbursement_funding(
                    loans_db,
                    cbs_db,
                    request.id,
                    teller_id,
                )

        self.assertEqual(error.exception.status_code, 500)
        self.assertIn(str(request.id), error.exception.detail)
        self.assertEqual(request.status_code, "FAILED")
        self.assertIn(str(request.id), request.last_error)
        self.assertNotIn("internal detail", request.last_error)

    def test_approval_pays_cash_from_drawer_and_posts_balanced_loan_journal(self):
        institution_id = uuid4()
        branch_id = uuid4()
        teller_id = uuid4()
        supervisor_id = uuid4()
        loan_id = uuid4()
        session_id = uuid4()
        drawer_id = uuid4()
        portfolio_gl_id = uuid4()
        funding_gl_id = uuid4()
        loan = SimpleNamespace(
            id=loan_id,
            institution_id=institution_id,
            branch_id=branch_id,
            client_id=uuid4(),
            loan_product_id=uuid4(),
            loan_application_id=None,
            account_id=None,
            disbursement_account_id=uuid4(),
            loan_number="LN-CASH-1",
            currency_code="RWF",
            principal_amount=Decimal("100000"),
            interest_rate=Decimal("12"),
            interest_method_code="DECLINING_BALANCE",
            repayment_frequency_code="MONTHLY",
            term_months=12,
            status_code="PENDING",
            total_fees_paid=Decimal("0"),
        )
        request = SimpleNamespace(
            id=uuid4(),
            loan_id=loan_id,
            teller_session_id=session_id,
            teller_drawer_id=drawer_id,
            requested_by=teller_id,
            amount=Decimal("100000"),
            fee_amount=Decimal("2000"),
            notes="Cash payout",
            status_code="PROCESSING",
            approved_by=None,
            approved_at=None,
            last_error=None,
        )
        teller_session = SimpleNamespace(
            id=session_id,
            drawer_id=drawer_id,
            teller_user_id=teller_id,
            branch_id=branch_id,
            currency_code="RWF",
            status="OPEN",
            total_cash_in=Decimal("0"),
            total_cash_out=Decimal("0"),
            transaction_count=0,
        )
        drawer = SimpleNamespace(
            id=drawer_id,
            institution_id=institution_id,
            branch_id=branch_id,
            currency_code="RWF",
            status="OPEN",
            is_active=True,
            balance=Decimal("0"),
        )
        product = SimpleNamespace(
            id=loan.loan_product_id,
            name="Cash Loan",
            currency_code="RWF",
            portfolio_gl_account_id=portfolio_gl_id,
            funding_gl_account_id=funding_gl_id,
            fee_income_gl_account_id=uuid4(),
        )
        account_product = SimpleNamespace(id=uuid4())
        drawer_gl = SimpleNamespace(
            id=uuid4(),
            institution_id=institution_id,
            code="1010-TILL",
            name="Cash in Till",
            is_active=True,
            is_postable=True,
            currency_code="RWF",
        )
        loans_db = MagicMock()
        loans_db.query.side_effect = lambda model: _query_result(
            loan if model is loan_models.Loan else SimpleNamespace(id=uuid4())
        )
        loans_added = []
        loans_db.add.side_effect = loans_added.append
        cbs_db = MagicMock()
        cbs_queries = {
            TellerSession: teller_session,
            TellerDrawer: drawer,
            AccountProduct: account_product,
        }
        cbs_db.query.side_effect = lambda model: _query_result(cbs_queries.get(model))
        cbs_added = []

        def capture_cbs_add(item):
            if getattr(item, "id", None) is None:
                item.id = uuid4()
            cbs_added.append(item)

        posted_entries = []

        def post_to_gl(_db, entry):
            self.assertEqual(entry.status_code, "DRAFT")
            self.assertIsNone(entry.posted_at)
            entry.status_code = "POSTED"
            entry.posted_at = datetime.utcnow()
            posted_entries.append(entry)

        cbs_db.add.side_effect = capture_cbs_add

        with patch("app.loans.services.get_loan_product", return_value=product), patch(
            "app.loans.services.enforce_eod_transaction_guard"
        ), patch("app.loans.services._validate_teller_loan_funding_source", return_value=SimpleNamespace(id=funding_gl_id)), patch(
            "app.teller.services._get_or_create_drawer_coa", return_value=drawer_gl
        ), patch(
            "app.gl.services._post_lines_to_general_ledger",
            side_effect=post_to_gl,
        ), patch("app.loans.services.generate_amortization_schedule"), patch(
            "app.account.services.AccountService.generate_account_number",
            return_value="LN-ACCOUNT-1",
        ), patch("app.notifications.services.dispatch_in_app_notification"):
            disbursement = services._disburse_loan_with_cbs(
                loans_db,
                cbs_db,
                loan_id,
                schemas.LoanDisbursementCreate(
                    amount=Decimal("100000"),
                    fee_amount=Decimal("2000"),
                    disbursed_by=teller_id,
                ),
                teller_session_id=session_id,
                disbursement_request=request,
                approved_by=supervisor_id,
            )

        teller_txns = [item for item in cbs_added if isinstance(item, TellerTransaction)]
        teller_txn = next(item for item in teller_txns if item.direction == "OUT")
        funding_txn = next(item for item in teller_txns if item.direction == "IN")
        loan_txn = next(item for item in cbs_added if isinstance(item, Transaction))
        loan_journal = next(
            entry
            for entry in posted_entries
            if entry.description.startswith("Loan Disbursement ")
        )
        disbursement_record = next(item for item in loans_added if isinstance(item, loan_models.LoanDisbursement))
        journal_lines = [item for item in cbs_added if isinstance(item, JournalEntryLine)]
        self.assertEqual(funding_txn.transaction_type, "LOAN_DISBURSEMENT_FUNDING")
        self.assertEqual(funding_txn.amount, Decimal("98000"))
        self.assertEqual(teller_txn.transaction_type, "LOAN_DISBURSEMENT")
        self.assertEqual(teller_txn.direction, "OUT")
        self.assertEqual(teller_txn.amount, Decimal("98000"))
        self.assertEqual(loan_txn.direction_code, "DEBIT")
        self.assertEqual(loan_txn.account_id, loan.account_id)
        self.assertEqual(loan_journal.transaction_id, loan_txn.id)
        self.assertEqual(drawer.balance, Decimal("0"))
        self.assertEqual(teller_session.total_cash_in, Decimal("98000"))
        self.assertEqual(teller_session.total_cash_out, Decimal("98000"))
        self.assertEqual(request.status_code, "APPROVED")
        self.assertEqual(request.approved_by, supervisor_id)
        self.assertEqual(disbursement.disbursement_account_id, None)
        self.assertEqual(disbursement.teller_transaction_id, teller_txn.id)
        self.assertEqual(len(journal_lines), 5)
        self.assertEqual(len(posted_entries), 2)
        self.assertEqual(disbursement_record.source_gl_account_id, funding_gl_id)
        self.assertEqual(disbursement_record.fee_amount, Decimal("2000"))
        self.assertEqual(
            sum(Decimal(str(line.debit_amount)) for line in journal_lines),
            sum(Decimal(str(line.credit_amount)) for line in journal_lines),
        )
        self.assertEqual(loan.status_code, "ACTIVE")


if __name__ == "__main__":
    unittest.main()
