"""
DOEZ Core Banking System — Automated Scheduled Backup Service
Runs a lightweight background scheduler thread (default: every 60 minutes)
that persists its configuration to backups/autobackup_config.json and can
be adjusted live from the Backups UI.
"""
from __future__ import annotations

import json
import logging
import os
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from app.admin.backup_service import (
    BACKUP_ROOT,
    DB_BACKUP_DIR,
    FULL_BACKUP_DIR,
    IMAGES_BACKUP_DIR,
    BackupService,
)

logger = logging.getLogger("doez.auto_backup")

CONFIG_PATH = os.path.join(BACKUP_ROOT, "autobackup_config.json")
VALID_BACKUP_TYPES = {"DATABASE", "IMAGES", "FULL_SYSTEM"}

DEFAULT_CONFIG: Dict[str, Any] = {
    "enabled": True,
    "interval_minutes": 60,
    "backup_type": "DATABASE",
    "retention_count": 24,
    "last_run_at": None,
    "next_run_at": None,
    "last_status": None,
    "last_backup_name": None,
    "last_error": None,
}


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: Optional[datetime]) -> Optional[str]:
    return dt.isoformat() if dt else None


def _parse_iso(val: Optional[str]) -> Optional[datetime]:
    if not val:
        return None
    try:
        dt = datetime.fromisoformat(val)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def _prune_old_backups(backup_type: str, retention_count: int) -> None:
    if retention_count <= 0:
        return
    dir_map = {
        "DATABASE": DB_BACKUP_DIR,
        "IMAGES": IMAGES_BACKUP_DIR,
        "FULL_SYSTEM": FULL_BACKUP_DIR,
    }
    target_dir = dir_map.get(backup_type)
    if not target_dir or not os.path.isdir(target_dir):
        return
    try:
        files = [
            os.path.join(target_dir, f)
            for f in os.listdir(target_dir)
            if os.path.isfile(os.path.join(target_dir, f))
        ]
        files.sort(key=lambda p: os.path.getmtime(p), reverse=True)
        for stale in files[retention_count:]:
            try:
                os.remove(stale)
            except OSError:
                pass
    except Exception as exc:
        logger.warning("Auto-backup retention pruning failed: %s", exc)


class AutoBackupScheduler:
    _lock = threading.RLock()
    _stop_event = threading.Event()
    _wake_event = threading.Event()
    _thread: Optional[threading.Thread] = None
    _is_running: bool = False
    _config: Dict[str, Any] = dict(DEFAULT_CONFIG)

    @classmethod
    def _load_config(cls) -> Dict[str, Any]:
        with cls._lock:
            cfg = dict(DEFAULT_CONFIG)
            if os.path.exists(CONFIG_PATH):
                try:
                    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                        loaded = json.load(f)
                    if isinstance(loaded, dict):
                        cfg.update(loaded)
                except Exception as exc:
                    logger.warning("Failed to read auto-backup config, using defaults: %s", exc)
            # Ensure valid bounds
            cfg["enabled"] = bool(cfg.get("enabled", True))
            cfg["interval_minutes"] = max(5, min(10080, int(cfg.get("interval_minutes", 60))))
            if cfg.get("backup_type") not in VALID_BACKUP_TYPES:
                cfg["backup_type"] = "DATABASE"
            cfg["retention_count"] = max(0, min(500, int(cfg.get("retention_count", 24))))

            if cfg["enabled"]:
                next_dt = _parse_iso(cfg.get("next_run_at"))
                if next_dt is None or next_dt < _utc_now():
                    cfg["next_run_at"] = _iso(_utc_now() + timedelta(minutes=cfg["interval_minutes"]))
            else:
                cfg["next_run_at"] = None

            cls._config = cfg
            cls._save_config_unlocked()
            return dict(cls._config)

    @classmethod
    def _save_config_unlocked(cls) -> None:
        try:
            os.makedirs(BACKUP_ROOT, exist_ok=True)
            tmp_path = CONFIG_PATH + ".tmp"
            with open(tmp_path, "w", encoding="utf-8") as f:
                json.dump(cls._config, f, indent=2)
            os.replace(tmp_path, CONFIG_PATH)
        except Exception as exc:
            logger.warning("Failed to persist auto-backup config: %s", exc)

    @classmethod
    def start(cls) -> None:
        with cls._lock:
            if cls._thread is not None and cls._thread.is_alive():
                return
            cls._load_config()
            cls._stop_event.clear()
            cls._wake_event.clear()
            cls._thread = threading.Thread(
                target=cls._loop,
                name="doez-auto-backup-scheduler",
                daemon=True,
            )
            cls._thread.start()
            logger.info(
                "Auto-backup scheduler started (enabled=%s, interval=%sm, type=%s, next=%s)",
                cls._config["enabled"],
                cls._config["interval_minutes"],
                cls._config["backup_type"],
                cls._config["next_run_at"],
            )

    @classmethod
    def stop(cls) -> None:
        cls._stop_event.set()
        cls._wake_event.set()

    @classmethod
    def get_status(cls) -> Dict[str, Any]:
        with cls._lock:
            if not os.path.exists(CONFIG_PATH):
                cls._load_config()
            return {
                **cls._config,
                "is_running": cls._is_running,
                "scheduler_active": bool(cls._thread is not None and cls._thread.is_alive()),
            }

    @classmethod
    def update_config(
        cls,
        enabled: Optional[bool] = None,
        interval_minutes: Optional[int] = None,
        backup_type: Optional[str] = None,
        retention_count: Optional[int] = None,
    ) -> Dict[str, Any]:
        with cls._lock:
            if enabled is not None:
                cls._config["enabled"] = bool(enabled)
            if interval_minutes is not None:
                mins = int(interval_minutes)
                if mins < 5 or mins > 10080:
                    raise ValueError("interval_minutes must be between 5 minutes and 10080 minutes (7 days)")
                cls._config["interval_minutes"] = mins
            if backup_type is not None:
                bt = backup_type.upper()
                if bt not in VALID_BACKUP_TYPES:
                    raise ValueError(f"backup_type must be one of {sorted(VALID_BACKUP_TYPES)}")
                cls._config["backup_type"] = bt
            if retention_count is not None:
                rc = int(retention_count)
                if rc < 0 or rc > 500:
                    raise ValueError("retention_count must be between 0 (unlimited) and 500")
                cls._config["retention_count"] = rc

            if cls._config["enabled"]:
                cls._config["next_run_at"] = _iso(_utc_now() + timedelta(minutes=cls._config["interval_minutes"]))
            else:
                cls._config["next_run_at"] = None

            cls._save_config_unlocked()
            cls._wake_event.set()
            return cls.get_status()

    @classmethod
    def execute_backup_now(cls) -> Dict[str, Any]:
        with cls._lock:
            if cls._is_running:
                return cls.get_status()
            cls._is_running = True
            backup_type = cls._config["backup_type"]
            retention_count = cls._config["retention_count"]
            interval_minutes = cls._config["interval_minutes"]
            enabled = cls._config["enabled"]

        try:
            if backup_type == "IMAGES":
                result = BackupService.backup_images(None)  # type: ignore[arg-type]
            elif backup_type == "FULL_SYSTEM":
                result = BackupService.backup_full_system(None)  # type: ignore[arg-type]
            else:
                result = BackupService.backup_database(None)  # type: ignore[arg-type]

            _prune_old_backups(backup_type, retention_count)

            now = _utc_now()
            with cls._lock:
                cls._config["last_run_at"] = _iso(now)
                cls._config["last_status"] = "SUCCESS"
                cls._config["last_backup_name"] = result.get("backup_name")
                cls._config["last_error"] = None
                if enabled and cls._config["enabled"]:
                    cls._config["next_run_at"] = _iso(now + timedelta(minutes=cls._config["interval_minutes"]))
                cls._save_config_unlocked()
        except Exception as exc:
            logger.exception("Scheduled auto-backup failed: %s", exc)
            now = _utc_now()
            with cls._lock:
                cls._config["last_run_at"] = _iso(now)
                cls._config["last_status"] = "ERROR"
                cls._config["last_error"] = str(exc)[:300]
                if cls._config["enabled"]:
                    cls._config["next_run_at"] = _iso(now + timedelta(minutes=interval_minutes))
                cls._save_config_unlocked()
        finally:
            with cls._lock:
                cls._is_running = False

        return cls.get_status()

    @classmethod
    def _loop(cls) -> None:
        while not cls._stop_event.is_set():
            cls._wake_event.clear()
            should_run = False
            with cls._lock:
                if cls._config.get("enabled") and not cls._is_running:
                    next_dt = _parse_iso(cls._config.get("next_run_at"))
                    if next_dt is None:
                        cls._config["next_run_at"] = _iso(
                            _utc_now() + timedelta(minutes=cls._config["interval_minutes"])
                        )
                        cls._save_config_unlocked()
                    elif _utc_now() >= next_dt:
                        should_run = True

            if should_run:
                cls.execute_backup_now()

            cls._wake_event.wait(timeout=15)
