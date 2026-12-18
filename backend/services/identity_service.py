"""Doez CBS — Identity, Auth, RBAC, Licensing & Institution Microservice (Port 8001)."""
import sys
from pathlib import Path

_backend_dir = str(Path(__file__).resolve().parent.parent)
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

from app.config import settings
from app.auth.routers import router as auth_router
from app.admin.routers import router as admin_router
from app.rbac.routers import router as rbac_router
from app.security.routers import router as security_router
from app.institution.routers import router as institution_router
from app.system.routers import router as system_router
from app.licensing.routers import router as licensing_router
from app.currencies.routers import router as currencies_router
from app.notifications.routers import router as notifications_router
from app.admin.auto_backup import AutoBackupScheduler
from services.internal_routers import identity_internal_router
from services.base_app import create_service_app

app = create_service_app(
    service_name="identity",
    title="Identity, Auth, RBAC & Institution Service",
    routers=[
        auth_router,
        admin_router,
        rbac_router,
        security_router,
        institution_router,
        system_router,
        licensing_router,
        currencies_router,
        notifications_router,
        identity_internal_router,
    ],
    db_name=settings.IDENTITY_DB_NAME,
    port=8001,
)


@app.on_event("startup")
def _start_auto_backup_scheduler():
    AutoBackupScheduler.start()


@app.on_event("shutdown")
def _stop_auto_backup_scheduler():
    AutoBackupScheduler.stop()

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("services.identity_service:app", host="0.0.0.0", port=8001)
