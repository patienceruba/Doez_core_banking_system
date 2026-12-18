import unittest
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import patch

from fastapi import HTTPException

from app.account.schemas import AccountUpdate
from app.account.services import AccountService


class AccountStatusRulesTests(unittest.TestCase):
    def setUp(self):
        self.account = SimpleNamespace(status_code="0", updated_at=None)
        self.db = SimpleNamespace(commit=lambda: None, refresh=lambda account: None)
        self.account_id = uuid4()

    def test_system_managed_statuses_cannot_be_set_manually(self):
        for requested_status in ("1", "INACTIVE", "3", "DORMANT", "4", "EXPIRED", "5", "MATURED"):
            with self.subTest(status=requested_status):
                self.account.status_code = "0"
                with patch.object(AccountService, "get_account", return_value=self.account):
                    with self.assertRaises(HTTPException) as error:
                        AccountService.update_account(
                            self.db,
                            self.account_id,
                            AccountUpdate(status_code=requested_status),
                        )

                self.assertEqual(error.exception.status_code, 400)
                self.assertEqual(self.account.status_code, "0")

    def test_existing_system_managed_status_can_be_preserved_while_editing_notes(self):
        self.account.status_code = "DORMANT"
        with patch.object(AccountService, "get_account", return_value=self.account):
            AccountService.update_account(
                self.db,
                self.account_id,
                AccountUpdate(status_code="3", notes="Reviewed"),
            )

        self.assertEqual(self.account.status_code, "3")
        self.assertEqual(self.account.notes, "Reviewed")


if __name__ == "__main__":
    unittest.main()
