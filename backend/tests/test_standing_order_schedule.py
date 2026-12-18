import unittest
from datetime import date

from app.payments.services import (
    _first_standing_order_date,
    _next_standing_order_date,
)


class StandingOrderScheduleTests(unittest.TestCase):
    def test_weekly_schedule_uses_monday_based_weekday(self):
        self.assertEqual(
            _first_standing_order_date(date(2024, 1, 1), "WEEKLY", 2),
            date(2024, 1, 3),
        )
        self.assertEqual(
            _first_standing_order_date(date(2024, 1, 4), "WEEKLY", 2),
            date(2024, 1, 10),
        )

    def test_monthly_day_31_clamps_then_recovers_next_month(self):
        february = _first_standing_order_date(date(2024, 1, 31), "MONTHLY", 31)
        self.assertEqual(february, date(2024, 1, 31))
        february = _next_standing_order_date(february, "MONTHLY", 31)
        self.assertEqual(february, date(2024, 2, 29))
        self.assertEqual(
            _next_standing_order_date(february, "MONTHLY", 31),
            date(2024, 3, 31),
        )


if __name__ == "__main__":
    unittest.main()
