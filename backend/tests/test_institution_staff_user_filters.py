import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

from app.institution.services import InstitutionService


class StubQuery:
    def __init__(self, *, first=None):
        self.first_result = first
        self.filters = []

    def outerjoin(self, *_args):
        return self

    def filter(self, *criteria):
        self.filters.extend(criteria)
        return self

    def order_by(self, *_args):
        return self

    def offset(self, *_args):
        return self

    def limit(self, *_args):
        return self

    def first(self):
        return self.first_result

    def all(self):
        return []


class StaffUserFilterTests(unittest.TestCase):
    def test_institution_filter_scopes_users_without_reassigning_other_employees(self):
        institution_id = uuid4()
        institution_query = StubQuery(first=SimpleNamespace(id=uuid4()))
        staff_query = StubQuery()
        db = MagicMock()
        db.query.side_effect = [institution_query, staff_query]

        users = InstitutionService.list_staff_users(db, institution_id=institution_id)

        self.assertEqual(users, [])
        self.assertEqual(db.query.call_count, 2)
        self.assertTrue(any("employees.institution_id" in str(item) for item in staff_query.filters))
        self.assertTrue(any(str(institution_id) in str(item) for item in staff_query.filters))


if __name__ == "__main__":
    unittest.main()
