"""Doez CBS — Payments, Teller, Mobile & Integrations Microservice (Port 8007)."""
import sys
from pathlib import Path

_backend_dir = str(Path(__file__).resolve().parent.parent)
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

from app.config import settings
from app.payments.routers import router as payments_router
from app.teller.routers import router as teller_router
from app.mobile.routers import router as mobile_router
from app.integration.routers import router as integration_router
from app.cheques.routers import router as cheques_router
from app.atm.routers import router as atm_router
from app.payments.services import start_standing_order_scheduler, stop_standing_order_scheduler
from services.base_app import create_service_app

app = create_service_app(
    service_name="payments",
    title="Payments, Teller, Mobile, Cheques & ATM Service",
    routers=[
        payments_router,
        teller_router,
        mobile_router,
        integration_router,
        cheques_router,
        atm_router,
    ],
    db_name=settings.PAYMENTS_DB_NAME,
    port=8007,
    extra_startup=start_standing_order_scheduler,
    extra_shutdown=stop_standing_order_scheduler,
)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("services.payments_service:app", host="0.0.0.0", port=8007)
