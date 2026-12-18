"""Doez CBS — Customer, Accounts, Savings & Documents Microservice (Port 8002)."""
import sys
from pathlib import Path

_backend_dir = str(Path(__file__).resolve().parent.parent)
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

from app.config import settings
from app.client.routers import router as client_router
from app.account.routers import router as account_router
from app.savings.routers import router as savings_router
from app.documents.routers import router as documents_router
from services.internal_routers import accounts_internal_router
from services.base_app import create_service_app

app = create_service_app(
    service_name="accounts",
    title="Customer, Accounts, Savings & Documents Service",
    routers=[
        client_router,
        account_router,
        savings_router,
        documents_router,
        accounts_internal_router,
    ],
    db_name=settings.ACCOUNTS_DB_NAME,
    port=8002,
)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("services.accounts_service:app", host="0.0.0.0", port=8002)
