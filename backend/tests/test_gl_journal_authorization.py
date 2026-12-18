import unittest

from fastapi.routing import APIRoute

from app.auth.core import get_current_financial_user
from app.gl.routers import router


def _dependency_calls(dependant):
    calls = []
    for dependency in dependant.dependencies:
        calls.append(dependency.call)
        calls.extend(_dependency_calls(dependency))
    return calls


class JournalAuthorizationTests(unittest.TestCase):
    def test_create_and_post_do_not_require_a_gl_ledger_assignment(self):
        routes = {
            route.path: route
            for route in router.routes
            if isinstance(route, APIRoute)
        }

        for path in (
            "/gl/journal-entries",
            "/gl/journal-entries/{entry_id}/post",
        ):
            with self.subTest(path=path):
                self.assertNotIn(
                    get_current_financial_user,
                    _dependency_calls(routes[path].dependant),
                )

    def test_reversals_keep_the_financial_user_guard(self):
        route = next(
            route
            for route in router.routes
            if isinstance(route, APIRoute)
            and route.path == "/gl/journal-entries/{entry_id}/reverse"
        )

        self.assertIn(
            get_current_financial_user,
            _dependency_calls(route.dependant),
        )


if __name__ == "__main__":
    unittest.main()
