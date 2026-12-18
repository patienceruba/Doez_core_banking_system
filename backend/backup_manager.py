"""
DOEZ Core Banking System — Command-Line Backup Runner
Usage:
    python backup_manager.py --all       # Backup both database and images
    python backup_manager.py --db        # Backup database only
    python backup_manager.py --images    # Backup images and media only
    python backup_manager.py --list      # List all available backup archives
"""
import os
import sys
import argparse
from datetime import datetime

# Add current directory to path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.database import SessionLocal
from app.admin.backup_service import BackupService


def main():
    parser = argparse.ArgumentParser(description="DOEZ CBS Automated Backup Runner")
    parser.add_argument("--all", action="store_true", help="Perform full system backup (DB + Images)")
    parser.add_argument("--db", action="store_true", help="Backup PostgreSQL database tables and data")
    parser.add_argument("--images", action="store_true", help="Backup all logos, KYC photos, avatars, and documents")
    parser.add_argument("--list", action="store_true", help="List all generated backup files")

    args = parser.parse_args()

    # Default to --all if no arguments provided
    if not (args.all or args.db or args.images or args.list):
        args.all = True

    db = SessionLocal()
    try:
        print("=" * 65)
        print("  DOEZ CORE BANKING SYSTEM — ENTERPRISE BACKUP ENGINE")
        print("=" * 65)
        print(f"Timestamp: {datetime.utcnow().strftime('%Y-%m-%d %H:%M:%S UTC')}\n")

        if args.list:
            backups = BackupService.list_all_backups()
            print(f"Found {len(backups)} backup archive(s):\n")
            for b in backups:
                print(f"  [{b['category']}] {b['filename']} ({b['size_human']}) - {b['created_at']}")
            return

        if args.all:
            print("▶ Starting FULL CBS SYSTEM BACKUP (Database + Media Assets)...")
            res = BackupService.backup_full_system(db)
            print(f"✔ FULL BACKUP SUCCESSFUL!")
            print(f"  Archive:   {res['backup_name']}")
            print(f"  Path:      {res['file_path']}")
            print(f"  Size:      {res['file_size_human']}")
            print(f"  DB Tables: {res['database_backup']['total_tables']} ({res['database_backup']['total_records']} rows)")
            print(f"  Images:    {res['images_backup']['total_images_extracted']} items extracted")
            return

        if args.db:
            print("▶ Starting DATABASE BACKUP (PostgreSQL Dump & Data JSON)...")
            res = BackupService.backup_database(db)
            print(f"✔ DATABASE BACKUP SUCCESSFUL!")
            print(f"  Archive:   {res['backup_name']}")
            print(f"  Path:      {res['file_path']}")
            print(f"  Size:      {res['file_size_human']}")
            print(f"  Tables:    {res['total_tables']} tables, {res['total_records']} total records")

        if args.images:
            print("▶ Starting IMAGES & MEDIA ASSET BACKUP...")
            res = BackupService.backup_images(db)
            print(f"✔ IMAGES BACKUP SUCCESSFUL!")
            print(f"  Archive:   {res['backup_name']}")
            print(f"  Path:      {res['file_path']}")
            print(f"  Size:      {res['file_size_human']}")
            print(f"  Extracted: {res['total_images_extracted']} items")
            for cat, count in res['category_breakdown'].items():
                print(f"    - {cat}: {count}")

    except Exception as e:
        print(f"\n✖ Backup error: {str(e)}")
        sys.exit(1)
    finally:
        db.close()
        print("\n" + "=" * 65)


if __name__ == "__main__":
    main()
