"""
DOEZ Core Banking System — Enterprise Multi-Database SQL Backup Service
Handles automated and on-demand backups for:
1. All configured PostgreSQL databases exported as gzip-compressed .sql.gz files
   (CBS core, identity, accounts, ledger, loans, assets, payments, reporting)
2. Media & Images (Uploads, KYC photos, institution logos, avatars, documents)
3. Full system snapshot bundles (.zip)
"""
from __future__ import annotations

import os
import re
import gzip
import base64
import json
import zipfile
import shutil
import tempfile
import subprocess
from datetime import datetime, date, time
from decimal import Decimal
from uuid import UUID
from typing import Dict, Any, List, Tuple
from sqlalchemy.orm import Session
from sqlalchemy import text, inspect

from app.config.config import settings
from app.config.database import SERVICE_ENGINES, identity_engine, accounts_engine

BACKUP_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "backups"))
DB_BACKUP_DIR = os.path.join(BACKUP_ROOT, "database")
IMAGES_BACKUP_DIR = os.path.join(BACKUP_ROOT, "images")
FULL_BACKUP_DIR = os.path.join(BACKUP_ROOT, "full_system")

for d in [BACKUP_ROOT, DB_BACKUP_DIR, IMAGES_BACKUP_DIR, FULL_BACKUP_DIR]:
    os.makedirs(d, exist_ok=True)


def _find_pg_dump() -> str | None:
    found = shutil.which("pg_dump")
    if found:
        return found
    for v in ["17", "16", "15", "14", "13"]:
        candidate = rf"C:\Program Files\PostgreSQL\{v}\bin\pg_dump.exe"
        if os.path.exists(candidate):
            return candidate
    return None


def _get_unique_databases() -> List[Tuple[str, Any, str]]:
    """Return list of (role_key, engine, db_name) deduplicated by PostgreSQL database name."""
    seen: set[str] = set()
    targets: List[Tuple[str, Any, str]] = []
    for role_key, eng in SERVICE_ENGINES.items():
        if eng is None:
            continue
        db_name = eng.url.database or role_key
        if db_name in seen:
            continue
        seen.add(db_name)
        targets.append((role_key, eng, db_name))
    return targets


def _sql_literal(val: Any) -> str:
    """Format a Python value as a safe PostgreSQL SQL literal."""
    if val is None:
        return "NULL"
    if isinstance(val, bool):
        return "TRUE" if val else "FALSE"
    if isinstance(val, (int, float, Decimal)):
        return str(val)
    if isinstance(val, UUID):
        return f"'{str(val)}'"
    if isinstance(val, (datetime, date, time)):
        return f"'{val.isoformat()}'"
    if isinstance(val, (bytes, bytearray, memoryview)):
        return f"'\\x{bytes(val).hex()}'"
    if isinstance(val, (dict, list)):
        escaped = json.dumps(val, default=str).replace("'", "''")
        return f"'{escaped}'"
    escaped = str(val).replace("'", "''")
    return f"'{escaped}'"


def _generate_python_sql_dump(eng: Any, db_name: str) -> Tuple[str, int, int, Dict[str, int]]:
    """Fallback pure-Python SQL generator when pg_dump is unavailable."""
    lines: List[str] = [
        f"-- DOEZ CBS SQL Backup for database: {db_name}",
        f"-- Generated at: {datetime.utcnow().isoformat()} UTC",
        "BEGIN;",
        "",
    ]
    inspector = inspect(eng)
    tables = inspector.get_table_names()
    table_counts: Dict[str, int] = {}
    total_rows = 0

    with eng.connect() as conn:
        for tbl in tables:
            try:
                res = conn.execute(text(f'SELECT * FROM "{tbl}"'))
                cols = list(res.keys())
                rows = res.fetchall()
                table_counts[tbl] = len(rows)
                total_rows += len(rows)
                if not rows:
                    continue
                col_list = ", ".join(f'"{c}"' for c in cols)
                lines.append(f"-- Table: {tbl} ({len(rows)} rows)")
                for row in rows:
                    vals = ", ".join(_sql_literal(v) for v in row)
                    lines.append(f'INSERT INTO "{tbl}" ({col_list}) VALUES ({vals}) ON CONFLICT DO NOTHING;')
                lines.append("")
            except Exception:
                table_counts[tbl] = 0

    lines.append("COMMIT;")
    return "\n".join(lines) + "\n", len(tables), total_rows, table_counts


class BackupService:
    @staticmethod
    def backup_database(db: Session) -> Dict[str, Any]:
        """
        Exports ALL configured PostgreSQL databases across the Doez CBS platform
        as gzip-compressed .sql.gz files packaged into a single .zip archive.
        Uses pg_dump -Fp (plain SQL) streamed into gzip when available, with automatic pure-Python SQL fallback.
        """
        timestamp = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
        zip_filename = f"doez_cbs_all_databases_backup_{timestamp}.zip"
        zip_path = os.path.join(DB_BACKUP_DIR, zip_filename)
        pg_dump_bin = _find_pg_dump()

        targets = _get_unique_databases()

        table_counts: Dict[str, int] = {}
        database_breakdown: Dict[str, Dict[str, Any]] = {}
        databases_covered: List[str] = []
        archived_sql_gz_names: List[str] = []
        total_tables = 0
        total_rows = 0

        with tempfile.TemporaryDirectory() as tmp_dir, zipfile.ZipFile(zip_path, "w") as zf:
            for role_key, eng, db_name in targets:
                db_sql_gz_name = f"{db_name}_backup_{timestamp}.sql.gz"
                db_sql_path = os.path.join(tmp_dir, db_sql_gz_name)
                try:
                    inspector = inspect(eng)
                    tables = inspector.get_table_names()
                    db_rows = 0
                    with eng.connect() as conn:
                        for tbl in tables:
                            try:
                                cnt = conn.execute(text(f'SELECT COUNT(*) FROM "{tbl}"')).scalar() or 0
                                table_counts[f"{db_name}.{tbl}"] = int(cnt)
                                db_rows += int(cnt)
                            except Exception:
                                table_counts[f"{db_name}.{tbl}"] = 0

                    dumped_via_pg = False
                    if pg_dump_bin:
                        try:
                            url = eng.url
                            cmd = [
                                pg_dump_bin,
                                "-h", url.host or settings.DB_HOST or "localhost",
                                "-p", str(url.port or settings.DB_PORT or 5432),
                                "-U", url.username or settings.DB_USER or "doez_cbs_user",
                                "-d", db_name,
                                "-F", "p",
                                "--no-owner",
                                "--no-privileges",
                                "--inserts",
                            ]
                            env = os.environ.copy()
                            env["PGPASSWORD"] = str(url.password or settings.DB_PASSWORD or "")
                            proc = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                            try:
                                with gzip.open(db_sql_path, "wb", compresslevel=6) as gz_out:
                                    if proc.stdout is not None:
                                        shutil.copyfileobj(proc.stdout, gz_out)
                                proc.wait(timeout=60)
                            finally:
                                if proc.stdout:
                                    proc.stdout.close()
                                if proc.stderr:
                                    proc.stderr.close()
                            if proc.returncode == 0 and os.path.exists(db_sql_path) and os.path.getsize(db_sql_path) > 20:
                                dumped_via_pg = True
                        except Exception:
                            dumped_via_pg = False

                    if not dumped_via_pg:
                        sql_content, _, _, _ = _generate_python_sql_dump(eng, db_name)
                        with gzip.open(db_sql_path, "wt", encoding="utf-8", compresslevel=6) as gz_out:
                            gz_out.write(sql_content)

                    # Already gzip-compressed; store directly inside the single .zip archive
                    zf.write(db_sql_path, arcname=db_sql_gz_name, compress_type=zipfile.ZIP_STORED)
                    archived_sql_gz_names.append(db_sql_gz_name)
                    total_tables += len(tables)
                    total_rows += db_rows
                    databases_covered.append(db_name)
                    database_breakdown[db_name] = {
                        "service_role": role_key,
                        "status": "OK",
                        "method": "pg_dump" if dumped_via_pg else "python_sql",
                        "file": db_sql_gz_name,
                        "size_bytes": os.path.getsize(db_sql_path),
                        "tables": len(tables),
                        "rows": db_rows,
                    }

                except Exception as exc:
                    database_breakdown[db_name] = {
                        "service_role": role_key,
                        "status": "SKIPPED",
                        "error": str(exc)[:200],
                        "tables": 0,
                        "rows": 0,
                    }

            manifest = {
                "system": "DOEZ Core Banking System",
                "backup_type": "MULTI_DATABASE_SQL_GZ_BUNDLE",
                "timestamp": datetime.utcnow().isoformat(),
                "databases_covered": databases_covered,
                "total_tables": total_tables,
                "total_records": total_rows,
                "files": archived_sql_gz_names,
                "database_breakdown": database_breakdown,
            }
            zf.writestr("backup_manifest.json", json.dumps(manifest, indent=2), compress_type=zipfile.ZIP_DEFLATED)

        file_size = os.path.getsize(zip_path)

        return {
            "status": "SUCCESS",
            "type": "DATABASE_BACKUP",
            "backup_name": zip_filename,
            "file_path": zip_path,
            "sql_files": archived_sql_gz_names,
            "file_size_bytes": file_size,
            "file_size_human": f"{(file_size / (1024 * 1024)):.2f} MB" if file_size > 1024 * 1024 else f"{(file_size / 1024):.2f} KB",
            "databases_covered": databases_covered,
            "database_breakdown": database_breakdown,
            "total_tables": total_tables,
            "total_records": total_rows,
            "table_breakdown": table_counts,
            "timestamp": datetime.utcnow().isoformat(),
        }

    @staticmethod
    def backup_images(db: Session) -> Dict[str, Any]:
        """
        Extracts and archives all images, logos, KYC photos, avatars, and documents
        across both disk uploads and the identity/accounts databases.
        """
        timestamp = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
        zip_filename = f"doez_cbs_images_backup_{timestamp}.zip"
        zip_path = os.path.join(IMAGES_BACKUP_DIR, zip_filename)

        extracted_count = 0
        categories_count: Dict[str, int] = {
            "institution_logos": 0,
            "user_profiles": 0,
            "client_kyc_photos": 0,
            "document_files": 0,
            "static_assets": 0,
        }

        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
            public_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "frontend", "doez", "public"))
            if os.path.exists(public_dir):
                for root, _, files in os.walk(public_dir):
                    for f in files:
                        if f.lower().endswith((".png", ".jpg", ".jpeg", ".svg", ".webp", ".ico")):
                            full_f = os.path.join(root, f)
                            rel_f = os.path.relpath(full_f, public_dir)
                            zf.write(full_f, arcname=f"static_assets/{rel_f}")
                            categories_count["static_assets"] += 1
                            extracted_count += 1

            uploads_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "uploads"))
            if os.path.exists(uploads_dir):
                for root, _, files in os.walk(uploads_dir):
                    for f in files:
                        full_f = os.path.join(root, f)
                        rel_f = os.path.relpath(full_f, uploads_dir)
                        zf.write(full_f, arcname=f"uploaded_files/{rel_f}")
                        categories_count["document_files"] += 1
                        extracted_count += 1

            try:
                with identity_engine.connect() as conn:
                    insts = conn.execute(text("SELECT id, name, code, logo FROM institutions WHERE logo IS NOT NULL")).fetchall()
                    for inst in insts:
                        inst_id, _inst_name, inst_code, logo_str = inst[0], inst[1], inst[2], inst[3]
                        if logo_str:
                            clean_code = re.sub(r"[^a-zA-Z0-9_-]", "_", inst_code or str(inst_id)[:8])
                            _save_image_to_zip(zf, logo_str, f"institution_logos/{clean_code}_logo")
                            categories_count["institution_logos"] += 1
                            extracted_count += 1

                    users = conn.execute(text("SELECT id, username, profile_image FROM users WHERE profile_image IS NOT NULL")).fetchall()
                    for u in users:
                        uid, uname, img_str = u[0], u[1], u[2]
                        if img_str:
                            clean_u = re.sub(r"[^a-zA-Z0-9_-]", "_", uname or str(uid)[:8])
                            _save_image_to_zip(zf, img_str, f"user_profiles/{clean_u}_avatar")
                            categories_count["user_profiles"] += 1
                            extracted_count += 1
            except Exception:
                pass

            try:
                acc_insp = inspect(accounts_engine)
                acc_tables = acc_insp.get_table_names()
                client_table = "client" if "client" in acc_tables else ("clients" if "clients" in acc_tables else None)
                if client_table:
                    cols = [c["name"] for c in acc_insp.get_columns(client_table)]
                    select_cols = ["id", "client_number"] if "client_number" in cols else ["id"]
                    for candidate in ["photo_image", "signature_image", "profile_image", "passport_photo", "id_document_image"]:
                        if candidate in cols:
                            select_cols.append(candidate)

                    if len(select_cols) > (2 if "client_number" in cols else 1):
                        with accounts_engine.connect() as conn:
                            clients = conn.execute(text(f'SELECT {", ".join(select_cols)} FROM "{client_table}"')).fetchall()
                            start_idx = 2 if "client_number" in cols else 1
                            for c in clients:
                                cid = c[0]
                                cnum = c[1] if start_idx == 2 else str(cid)[:8]
                                clean_c = re.sub(r"[^a-zA-Z0-9_-]", "_", str(cnum or str(cid)[:8]))
                                for idx, col_name in enumerate(select_cols[start_idx:], start=start_idx):
                                    val = c[idx]
                                    if val:
                                        _save_image_to_zip(zf, val, f"client_kyc/{clean_c}_{col_name}")
                                        categories_count["client_kyc_photos"] += 1
                                        extracted_count += 1
            except Exception:
                pass

            manifest = {
                "backup_type": "IMAGES_AND_MEDIA",
                "created_at": datetime.utcnow().isoformat(),
                "total_items": extracted_count,
                "categories": categories_count,
            }
            zf.writestr("backup_manifest.json", json.dumps(manifest, indent=2))

        file_size = os.path.getsize(zip_path)

        return {
            "status": "SUCCESS",
            "type": "IMAGES_BACKUP",
            "backup_name": zip_filename,
            "file_path": zip_path,
            "file_size_bytes": file_size,
            "file_size_human": f"{(file_size / (1024 * 1024)):.2f} MB" if file_size > 1024 * 1024 else f"{(file_size / 1024):.2f} KB",
            "total_images_extracted": extracted_count,
            "category_breakdown": categories_count,
            "timestamp": datetime.utcnow().isoformat(),
        }

    @staticmethod
    def backup_full_system(db: Session) -> Dict[str, Any]:
        """
        Performs a full unified backup containing ALL database .sql dumps and all Media/Image assets.
        """
        timestamp = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
        db_res = BackupService.backup_database(db)
        img_res = BackupService.backup_images(db)

        full_zip_name = f"doez_cbs_FULL_BACKUP_{timestamp}.zip"
        full_zip_path = os.path.join(FULL_BACKUP_DIR, full_zip_name)

        with zipfile.ZipFile(full_zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
            if os.path.exists(db_res["file_path"]):
                zf.write(db_res["file_path"], arcname=f"database/{os.path.basename(db_res['file_path'])}", compress_type=zipfile.ZIP_STORED)
            if os.path.exists(img_res["file_path"]):
                zf.write(img_res["file_path"], arcname=f"media/{os.path.basename(img_res['file_path'])}", compress_type=zipfile.ZIP_STORED)

            summary_meta = {
                "system": "DOEZ Core Banking System",
                "backup_type": "COMPLETE_SYSTEM_SNAPSHOT",
                "timestamp": datetime.utcnow().isoformat(),
                "databases_covered": db_res.get("databases_covered", []),
                "database_summary": db_res,
                "media_summary": img_res,
            }
            zf.writestr("SYSTEM_BACKUP_SUMMARY.json", json.dumps(summary_meta, indent=2))

        file_size = os.path.getsize(full_zip_path)

        return {
            "status": "SUCCESS",
            "type": "FULL_SYSTEM_BACKUP",
            "backup_name": full_zip_name,
            "file_path": full_zip_path,
            "file_size_human": f"{(file_size / (1024 * 1024)):.2f} MB" if file_size > 1024 * 1024 else f"{(file_size / 1024):.2f} KB",
            "databases_covered": db_res.get("databases_covered", []),
            "database_backup": db_res,
            "images_backup": img_res,
            "timestamp": datetime.utcnow().isoformat(),
        }

    @staticmethod
    def list_all_backups() -> List[Dict[str, Any]]:
        """Lists all existing database, image, and full system backup archives."""
        items = []
        for category, directory in [("DATABASE", DB_BACKUP_DIR), ("IMAGES", IMAGES_BACKUP_DIR), ("FULL_SYSTEM", FULL_BACKUP_DIR)]:
            if os.path.exists(directory):
                for f in os.listdir(directory):
                    fp = os.path.join(directory, f)
                    if os.path.isfile(fp):
                        stat = os.stat(fp)
                        size_bytes = stat.st_size
                        size_str = f"{(size_bytes / (1024 * 1024)):.2f} MB" if size_bytes > 1024 * 1024 else f"{(size_bytes / 1024):.2f} KB"
                        items.append({
                            "category": category,
                            "filename": f,
                            "file_path": fp,
                            "size_bytes": size_bytes,
                            "size_human": size_str,
                            "created_at": datetime.fromtimestamp(stat.st_ctime).isoformat(),
                        })
        items.sort(key=lambda x: x["created_at"], reverse=True)
        return items


def _save_image_to_zip(zf: zipfile.ZipFile, data_str: str, base_arcname: str) -> None:
    """Helper to decode base64 data URLs or raw strings and store into zip file."""
    try:
        ext = "png"
        raw_bytes = None

        if data_str.startswith("data:"):
            header, encoded = data_str.split(",", 1)
            if "jpeg" in header or "jpg" in header:
                ext = "jpg"
            elif "svg" in header:
                ext = "svg"
            elif "webp" in header:
                ext = "webp"
            raw_bytes = base64.b64decode(encoded)
        elif len(data_str) > 100 and not data_str.startswith("http"):
            try:
                raw_bytes = base64.b64decode(data_str)
            except Exception:
                raw_bytes = data_str.encode("utf-8")
                ext = "txt"
        else:
            raw_bytes = data_str.encode("utf-8")
            ext = "txt"

        if raw_bytes:
            zf.writestr(f"{base_arcname}.{ext}", raw_bytes)
    except Exception:
        pass
