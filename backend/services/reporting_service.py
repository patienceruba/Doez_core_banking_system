"""Doez CBS — EOD, Provisioning, Reporting & Dashboard Microservice (Port 8009)."""
import sys
from pathlib import Path

_backend_dir = str(Path(__file__).resolve().parent.parent)
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

from app.config import settings
from app.eod.routers import router as eod_router
from app.provisioning.routers import router as provisioning_router
from app.repoting.routers import router as reporting_router
from app.dashboard.routers import router as dashboard_router
from services.base_app import create_service_app

app = create_service_app(
    service_name="reporting",
    title="EOD, Provisioning, Reporting & Dashboard Service",
    routers=[
        eod_router,
        provisioning_router,
        reporting_router,
        dashboard_router,
    ],
    db_name=settings.REPORTING_DB_NAME,
    port=8009,
)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("services.reporting_service:app", host="0.0.0.0", port=8009)
