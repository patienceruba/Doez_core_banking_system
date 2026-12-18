"""Doez CBS — Ledger, Transactions, GL, Fees & Reconciliation Microservice (Port 8003)."""
import sys
from pathlib import Path

_backend_dir = str(Path(__file__).resolve().parent.parent)
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

from app.config import settings
from app.transactions.routers import router as transactions_router
from app.gl.routers import router as gl_router
from app.fees.routers import router as fees_router
from app.reconciliation.routers import router as reconciliation_router
from services.internal_routers import ledger_internal_router
from services.base_app import create_service_app

app = create_service_app(
    service_name="ledger",
    title="Ledger, Transactions, GL, Fees & Reconciliation Service",
    routers=[
        transactions_router,
        gl_router,
        fees_router,
        reconciliation_router,
        ledger_internal_router,
    ],
    db_name=settings.LEDGER_DB_NAME,
    port=8003,
)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("services.ledger_service:app", host="0.0.0.0", port=8003)
