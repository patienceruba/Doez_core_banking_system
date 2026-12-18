import unittest
from decimal import Decimal
from types import SimpleNamespace

from app.loans.services import (
    _calculate_regulatory_provision,
    _classify_regulatory_policy,
    _ifrs9_stage_for_dpd,
)
from app.provisioning.services import DEFAULT_POLICIES


class IFRS9AndBNRProvisioningTests(unittest.TestCase):
    def test_ifrs9_dpd_stage_cutoffs_match_30_and_90_day_presumptions(self):
        self.assertEqual(_ifrs9_stage_for_dpd(30, 30, 90), 1)
        self.assertEqual(_ifrs9_stage_for_dpd(31, 30, 90), 2)
        self.assertEqual(_ifrs9_stage_for_dpd(90, 30, 90), 2)
        self.assertEqual(_ifrs9_stage_for_dpd(91, 30, 90), 3)

    def test_default_bnr_rates_use_existing_configurable_dpd_bands(self):
        bands = {policy["classification_code"]: policy for policy in DEFAULT_POLICIES}
        self.assertEqual(
            {code: bands[code]["provision_rate"] for code in bands},
            {
                "PASS": Decimal("1"),
                "WATCH": Decimal("5"),
                "SUBSTANDARD": Decimal("20"),
                "DOUBTFUL": Decimal("50"),
                "LOSS": Decimal("100"),
            },
        )
        self.assertEqual(
            [(bands[code]["min_dpd"], bands[code]["max_dpd"]) for code in bands],
            [(0, 0), (1, 29), (30, 59), (60, 89), (90, None)],
        )

    def test_regulatory_report_uses_same_policy_bands_as_provisioning(self):
        policies = [
            SimpleNamespace(
                classification_code=policy["classification_code"],
                min_dpd=policy["min_dpd"],
                max_dpd=policy["max_dpd"],
                provision_rate=policy["provision_rate"],
            )
            for policy in DEFAULT_POLICIES
        ]
        self.assertEqual(_classify_regulatory_policy(policies, 29).classification_code, "WATCH")
        self.assertEqual(_classify_regulatory_policy(policies, 30).classification_code, "SUBSTANDARD")
        self.assertEqual(_classify_regulatory_policy(policies, 90).classification_code, "LOSS")

    def test_regulatory_provision_uses_gross_performing_exposure_and_net_collateral_otherwise(self):
        pass_policy = SimpleNamespace(classification_code="PASS", provision_rate=Decimal("1"))
        substandard_policy = SimpleNamespace(classification_code="SUBSTANDARD", provision_rate=Decimal("20"))

        pass_base, pass_rate, pass_required = _calculate_regulatory_provision(
            pass_policy, Decimal("1000"), Decimal("100"), Decimal("300")
        )
        substandard_base, substandard_rate, substandard_required = _calculate_regulatory_provision(
            substandard_policy, Decimal("1000"), Decimal("100"), Decimal("300")
        )

        self.assertEqual((pass_base, pass_rate, pass_required), (Decimal("1100"), Decimal("1"), Decimal("11.0000")))
        self.assertEqual(
            (substandard_base, substandard_rate, substandard_required),
            (Decimal("800"), Decimal("20"), Decimal("160.0000")),
        )


if __name__ == "__main__":
    unittest.main()
