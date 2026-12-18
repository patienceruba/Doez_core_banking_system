"""Doez CBS — Loans, Origination, Collateral & IFRS 9 Microservice (Port 8004)."""
import sys
from pathlib import Path

_backend_dir = str(Path(__file__).resolve().parent.parent)
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

from app.config import settings
from app.loans.routers import router as loans_router
from services.base_app import create_service_app

app = create_service_app(
    service_name="loans",
    title="Loans, Origination, Collateral & IFRS 9 Service",
    routers=[loans_router],
    db_name=settings.LOANS_DB_NAME,
    port=8004,
)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("services.loans_service:app", host="0.0.0.0", port=8004)
