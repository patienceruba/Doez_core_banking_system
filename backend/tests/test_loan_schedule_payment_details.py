import unittest
from datetime import date, datetime
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

from app.loans.schemas import LoanInstallmentPaymentOut
from app.loans.services import _attach_installment_payment_details


class LoanSchedulePaymentDetailsTests(unittest.TestCase):
    def test_partial_payments_are_returned_separately_with_transaction_links(self):
        line_id = uuid4()
        repayment_ids = [uuid4(), uuid4()]
        source_ids = [uuid4(), uuid4()]
        loan_credit_ids = [uuid4(), uuid4()]
        line = SimpleNamespace(id=line_id)
        schedule = SimpleNamespace(lines=[line])
        repayments = [
            SimpleNamespace(
                id=repayment_ids[0],
                amount=Decimal("50000"),
                currency_code="RWF",
                paid_at=datetime(2026, 11, 25, 10),
                value_date=date(2026, 11, 25),
                channel_code="TELLER",
                notes="First part",
            ),
            SimpleNamespace(
                id=repayment_ids[1],
                amount=Decimal("34000"),
                currency_code="RWF",
                paid_at=datetime(2026, 11, 25, 11),
                value_date=date(2026, 11, 25),
                channel_code="MOBILE",
                notes=None,
            ),
        ]
        allocations = [
            SimpleNamespace(
                loan_schedule_line_id=line_id,
                loan_repayment_id=repayment_ids[0],
                principal_paid=Decimal("50000"),
                interest_paid=Decimal("0"),
                fees_paid=Decimal("0"),
                penalty_paid=Decimal("0"),
            ),
            SimpleNamespace(
                loan_schedule_line_id=line_id,
                loan_repayment_id=repayment_ids[1],
                principal_paid=Decimal("33333.33"),
                interest_paid=Decimal("666.67"),
                fees_paid=Decimal("0"),
                penalty_paid=Decimal("0"),
            ),
        ]
        links = [
            SimpleNamespace(
                repayment_id=repayment_id,
                source_debit_transaction_id=source_id,
                loan_credit_transaction_id=loan_credit_id,
            )
            for repayment_id, source_id, loan_credit_id in zip(
                repayment_ids,
                source_ids,
                loan_credit_ids,
            )
        ]

        def all_query(rows, ordered=False):
            query = MagicMock()
            query.filter.return_value = query
            query.order_by.return_value = query
            query.all.return_value = rows
            return query

        loans_db = MagicMock()
        loans_db.query.side_effect = [
            all_query(allocations, ordered=True),
            all_query(repayments),
            all_query(links),
        ]
        cbs_db = MagicMock()
        cbs_db.query.return_value.filter.return_value.all.return_value = [
            SimpleNamespace(
                id=transaction_id,
                external_reference=f"TX-{index}",
                status_code="POSTED",
            )
            for index, transaction_id in enumerate(source_ids + loan_credit_ids, start=1)
        ]

        _attach_installment_payment_details(loans_db, schedule, cbs_db)

        self.assertEqual(len(line.payments), 2)
        self.assertEqual(line.payments[0]["payment_amount"], Decimal("50000"))
        self.assertEqual(line.payments[0]["applied_amount"], Decimal("50000"))
        self.assertEqual(line.payments[0]["principal_paid"], Decimal("50000"))
        self.assertEqual(line.payments[0]["source_debit_status"], "POSTED")
        self.assertEqual(line.payments[1]["payment_amount"], Decimal("34000"))
        self.assertEqual(line.payments[1]["applied_amount"], Decimal("34000"))
        self.assertEqual(line.payments[1]["principal_paid"], Decimal("33333.33"))
        self.assertEqual(line.payments[1]["interest_paid"], Decimal("666.67"))
        self.assertEqual(line.payments[1]["loan_credit_status"], "POSTED")
        serialized_payment = LoanInstallmentPaymentOut.model_validate(line.payments[0])
        self.assertEqual(serialized_payment.applied_amount, Decimal("50000"))


if __name__ == "__main__":
    unittest.main()
