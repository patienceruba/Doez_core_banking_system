"""
Admin & Backup Router
=====================
System maintenance, permissions seeding, and automated Database & Image Backups.
"""
import os
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.auth.core import get_current_active_user
from app.admin.backup_service import BackupService, DB_BACKUP_DIR, IMAGES_BACKUP_DIR, FULL_BACKUP_DIR
from app.admin.auto_backup import AutoBackupScheduler

router = APIRouter(
    prefix="/admin",
    tags=["Admin & Backups"],
    dependencies=[Depends(get_current_active_user)],
)


@router.post(
    "/seed-permissions",
    summary="Seed all permissions from the built-in CSV",
)
def seed_permissions(db: Session = Depends(get_db)):
    from app.seeders.seed_permissions import seed_permissions as _seed
    return _seed(db)


@router.post(
    "/seed-csv-lookups",
    summary="Seed all master lookups & reference data from all CSV files",
)
def seed_csv_lookups(db: Session = Depends(get_db)):
    from app.seeders.seed_csv_lookups import seed_all_csv_lookups
    return seed_all_csv_lookups(db)


# ══════════════════════════════════════════════════════════════
#  Database & Image Backup Endpoints
# ══════════════════════════════════════════════════════════════

@router.post(
    "/backup/db",
    summary="Trigger instant Database Backup",
    description="Generates a full PostgreSQL database dump & table snapshot archive."
)
def backup_database(db: Session = Depends(get_db)):
    return BackupService.backup_database(db)


@router.post(
    "/backup/images",
    summary="Trigger instant Image & Media Backup",
    description="Extracts and archives all institution logos, client KYC photos, user avatars, and documents into a ZIP."
)
def backup_images(db: Session = Depends(get_db)):
    return BackupService.backup_images(db)


@router.post(
    "/backup/full",
    summary="Trigger Full CBS System Snapshot Backup",
    description="Creates a comprehensive bundle containing both Database and Media archives."
)
def backup_full_system(db: Session = Depends(get_db)):
    return BackupService.backup_full_system(db)


@router.get(
    "/backups",
    summary="List all available backups",
)
def list_backups():
    return BackupService.list_all_backups()


@router.get(
    "/backup/download/{category}/{filename}",
    summary="Download backup archive file",
)
def download_backup(category: str, filename: str):
    dir_map = {
        "DATABASE": DB_BACKUP_DIR,
        "IMAGES": IMAGES_BACKUP_DIR,
        "FULL_SYSTEM": FULL_BACKUP_DIR,
    }
    target_dir = dir_map.get(category.upper())
    if not target_dir:
        raise HTTPException(status_code=400, detail="Invalid backup category")

    filepath = os.path.join(target_dir, filename)
    if not os.path.exists(filepath):
        raise HTTPException(status_code=404, detail="Backup file not found")

    return FileResponse(
        filepath,
        media_type="application/octet-stream",
        filename=filename,
    )


# ══════════════════════════════════════════════════════════════
#  Automated Scheduled Backup Endpoints
# ══════════════════════════════════════════════════════════════

class AutoBackupScheduleUpdate(BaseModel):
    enabled: Optional[bool] = None
    interval_minutes: Optional[int] = Field(default=None, ge=5, le=10080)
    backup_type: Optional[str] = None
    retention_count: Optional[int] = Field(default=None, ge=0, le=500)


@router.get(
    "/backup/schedule",
    summary="Get automated backup schedule and live status",
)
def get_backup_schedule():
    return AutoBackupScheduler.get_status()


@router.put(
    "/backup/schedule",
    summary="Update automated backup schedule settings",
)
def update_backup_schedule(payload: AutoBackupScheduleUpdate):
    try:
        return AutoBackupScheduler.update_config(
            enabled=payload.enabled,
            interval_minutes=payload.interval_minutes,
            backup_type=payload.backup_type,
            retention_count=payload.retention_count,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post(
    "/backup/schedule/run-now",
    summary="Trigger the scheduled auto-backup immediately",
)
def run_scheduled_backup_now():
    return AutoBackupScheduler.execute_backup_now()
