"""Doez CBS — Fixed Assets & Depreciation Microservice (Port 8006)."""
import sys
from pathlib import Path

_backend_dir = str(Path(__file__).resolve().parent.parent)
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

from app.config import settings
from app.assets.routers import router as assets_router
from services.base_app import create_service_app

app = create_service_app(
    service_name="assets",
    title="Fixed Assets & Depreciation Service",
    routers=[assets_router],
    db_name=settings.ASSETS_DB_NAME,
    port=8006,
)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("services.assets_service:app", host="0.0.0.0", port=8006)
