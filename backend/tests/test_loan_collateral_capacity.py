import unittest
from decimal import Decimal
from types import SimpleNamespace
import uuid
from unittest.mock import patch

from fastapi import HTTPException
from app.loans.schemas import LoanCollateralCreate
from app.loans.schemas import LoanApplicationCreate
from app.loans.services import _calculate_collateral_loan_capacity, create_loan_application


def collateral(type_code, market_value, haircut_percentage=0):
    return LoanCollateralCreate(
        collateral_type_code=type_code,
        description="Test asset",
        market_value=Decimal(str(market_value)),
        haircut_percentage=Decimal(str(haircut_percentage)),
    )


def policy(max_ltv_percentage, is_active=True):
    return SimpleNamespace(
        max_ltv_percentage=Decimal(str(max_ltv_percentage)),
        is_active=is_active,
    )


class LoanCollateralCapacityTests(unittest.TestCase):
    def test_combines_collateral_types_using_market_value_and_configured_ltv(self):
        supported, missing = _calculate_collateral_loan_capacity(
            [
                collateral("REAL_ESTATE", 1000, haircut_percentage=90),
                collateral("VEHICLE", 500, haircut_percentage=80),
            ],
            {
                "REAL_ESTATE": policy(60),
                "VEHICLE": policy(40),
            },
        )

        self.assertEqual(supported, Decimal("800"))
        self.assertEqual(missing, [])
        self.assertGreaterEqual(supported, Decimal("750"))
        self.assertLess(supported, Decimal("900"))

    def test_ignores_collateral_without_an_active_positive_ltv_and_reports_types(self):
        supported, missing = _calculate_collateral_loan_capacity(
            [
                collateral("INACTIVE", 1000),
                collateral("UNCONFIGURED", 1000),
                collateral("ZERO_LTV", 1000),
                collateral("VALID", 100),
            ],
            {
                "INACTIVE": policy(80, is_active=False),
                "ZERO_LTV": policy(0),
                "VALID": policy(50),
            },
        )

        self.assertEqual(supported, Decimal("50"))
        self.assertEqual(missing, ["INACTIVE", "UNCONFIGURED", "ZERO_LTV"])

    def test_zero_market_value_has_no_support_but_is_not_missing_a_policy(self):
        supported, missing = _calculate_collateral_loan_capacity(
            [collateral("REAL_ESTATE", 0)],
            {"REAL_ESTATE": policy(80)},
        )

        self.assertEqual(supported, Decimal("0"))
        self.assertEqual(missing, [])

    def test_application_rejects_requested_amount_above_collateral_capacity(self):
        institution_id = uuid.uuid4()
        product_id = uuid.uuid4()
        product = SimpleNamespace(
            id=product_id,
            is_active=True,
            min_amount=Decimal("100"),
            max_amount=Decimal("10000"),
            min_term_months=1,
            max_term_months=36,
            requires_collateral=False,
            requires_guarantor=False,
        )
        payload = LoanApplicationCreate(
            institution_id=institution_id,
            client_id=uuid.uuid4(),
            loan_product_id=product_id,
            requested_amount=Decimal("900"),
            requested_term_months=12,
            collaterals=[collateral("REAL_ESTATE", 1000)],
        )

        with patch("app.loans.services.get_loan_product", return_value=product), patch(
            "app.loans.services.list_collateral_type_settings",
            return_value=[
                SimpleNamespace(
                    collateral_type_code="REAL_ESTATE",
                    is_active=True,
                    max_ltv_percentage=Decimal("80"),
                )
            ],
        ):
            with self.assertRaises(HTTPException) as raised:
                create_loan_application(None, payload)

        self.assertEqual(raised.exception.status_code, 400)
        self.assertIn("supports 800.00", raised.exception.detail)


if __name__ == "__main__":
    unittest.main()
