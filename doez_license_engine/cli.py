#!/usr/bin/env python3
"""
DOEZ CBS - Sovereign License Generation Authority Engine CLI
Command-line tool to mint and audit cryptographic licenses.

Usage:
  python cli.py --institution "Bank of Kigali" --tier TIER_1 --type ENTERPRISE --perpetual --out bank.lic
  python cli.py --verify bank.lic
"""

import sys
import os
import argparse
from datetime import datetime, timedelta

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from app import crypto
from app.config import settings


def mint_license(args):
    print("=" * 65)
    print("  DOEZ CBS - CRYPTOGRAPHIC LICENSE GENERATOR (CLI)")
    print("=" * 65)

    valid_until = None
    if not args.perpetual and args.days:
        valid_until = datetime.utcnow() + timedelta(days=int(args.days))

    inst_id = args.institution_id or "cli-issued-institution"
    inst_name = args.institution or "Licensed Financial Institution"
    lic_type = args.type.upper()
    tier = args.tier.upper()

    print(f" -> Institution:   {inst_name}")
    print(f" -> License Type:  {lic_type}")
    print(f" -> Tier:          {tier}")
    print(f" -> Perpetual:     {'Yes' if args.perpetual else f'No ({args.days} days)'}")
    if args.fingerprint:
        print(f" -> Hardware Lock: {args.fingerprint}")

    lic_key = args.key or f"DOEZ-{lic_type[:4]}-{datetime.utcnow().strftime('%Y%m%d')}"
    serial = args.serial or f"SN-CLI-{datetime.utcnow().strftime('%Y%m%d%H%M')}"

    payload, sig, token = crypto.generate_signed_license(
        institution_id=inst_id,
        institution_name=inst_name,
        license_key=lic_key,
        serial_number=serial,
        license_type=lic_type,
        tier=tier,
        environment=args.env or "PRODUCTION",
        valid_until=valid_until,
        grace_period_days=int(args.grace or 14),
        max_branches=int(args.branches) if args.branches else None,
        max_users=int(args.users) if args.users else None,
        max_accounts=int(args.accounts) if args.accounts else None,
        max_clients=int(args.clients) if args.clients else None,
        hardware_fingerprint=args.fingerprint.strip() if args.fingerprint else None
    )

    print("-" * 65)
    print(f" ✓ License Key:    {lic_key}")
    print(f" ✓ Serial Number:  {serial}")
    print(f" ✓ Signature (SHA):{sig[:24]}...")
    print("-" * 65)

    if args.out:
        out_path = os.path.abspath(args.out)
        with open(out_path, "w", encoding="utf-8") as f:
            f.write(token)
        print(f" ✓ Armored token saved to: {out_path}")
    else:
        print("\n--- BEGIN DOEZ CBS LICENSE TOKEN ---")
        print(token)
        print("--- END DOEZ CBS LICENSE TOKEN ---\n")

    print("=" * 65)


def verify_license_file(file_path):
    print("=" * 65)
    print(f"  VERIFYING LICENSE PACKAGE: {file_path}")
    print("=" * 65)
    if not os.path.exists(file_path):
        print(f"[!] File not found: {file_path}")
        return

    with open(file_path, "r", encoding="utf-8") as f:
        token = f.read().strip()

    try:
        payload, sig = crypto.decode_license_token(token)
        sig_ok = crypto.verify_license_signature(payload, sig)
        print(f" -> Signature Valid: {'✓ YES (Authentic)' if sig_ok else '✗ NO (Forged/Tampered)'}")
        print(f" -> Issued To:       {payload.get('issued_to')}")
        print(f" -> License Key:     {payload.get('license_key')}")
        print(f" -> Serial Number:   {payload.get('serial_number')}")
        print(f" -> Type / Tier:     {payload.get('license_type')} / {payload.get('tier')}")
        print(f" -> Valid Until:     {payload.get('valid_until') or 'Perpetual Lifetime'}")
        print(f" -> Enabled Modules: {len(payload.get('enabled_modules', []))} modules")
    except Exception as e:
        print(f"[!] Validation failed: {e}")
    print("=" * 65)


def main():
    parser = argparse.ArgumentParser(description="DOEZ CBS License Authority CLI")
    parser.add_argument("--institution", "-i", type=str, help="Institution name")
    parser.add_argument("--institution-id", type=str, help="Institution UUID")
    parser.add_argument("--type", "-t", type=str, default="ENTERPRISE", help="License type (ENTERPRISE, STANDARD, TRIAL, PERPETUAL)")
    parser.add_argument("--tier", type=str, default="TIER_1", help="Tier (TIER_1, TIER_2, TIER_3)")
    parser.add_argument("--env", type=str, default="PRODUCTION", help="Environment (PRODUCTION, UAT, PILOT)")
    parser.add_argument("--days", type=int, default=365, help="Validity duration in days")
    parser.add_argument("--perpetual", action="store_true", help="Issue perpetual lifetime license")
    parser.add_argument("--grace", type=int, default=14, help="Grace period days")
    parser.add_argument("--fingerprint", "-f", type=str, help="Hardware fingerprint to bind")
    parser.add_argument("--branches", type=int, help="Max branches limit")
    parser.add_argument("--users", type=int, help="Max users limit")
    parser.add_argument("--accounts", type=int, help="Max accounts limit")
    parser.add_argument("--clients", type=int, help="Max clients limit")
    parser.add_argument("--key", type=str, help="Custom license key")
    parser.add_argument("--serial", type=str, help="Custom serial number")
    parser.add_argument("--out", "-o", type=str, help="Output .lic file path")
    parser.add_argument("--verify", "-v", type=str, help="Verify and audit a .lic certificate file")

    args = parser.parse_args()

    if args.verify:
        verify_license_file(args.verify)
    elif args.institution:
        mint_license(args)
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
