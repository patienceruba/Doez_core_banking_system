#!/usr/bin/env python3
"""
DOEZ CBS - License Authority Engine Server Runner (Port 8005)
"""

import sys
import os
import argparse
import uvicorn

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from app.config import settings


def main():
    parser = argparse.ArgumentParser(description="Run DOEZ CBS License Authority Engine")
    parser.add_argument("--port", type=int, default=settings.LICENSE_ENGINE_PORT, help="Port to listen on (default: 8005)")
    parser.add_argument("--host", type=str, default=settings.LICENSE_ENGINE_HOST, help="Host to listen on (default: 0.0.0.0)")
    parser.add_argument("--reload", action="store_true", help="Enable live auto-reload for development")
    args = parser.parse_args()

    print("=" * 65)
    print("  DOEZ CBS - CRYPTOGRAPHIC LICENSE AUTHORITY ENGINE")
    print("=" * 65)
    print(f" -> Port:          {args.port} (ISOLATED FROM CBS PORT {settings.CBS_PORT})")
    print(f" -> Host:          {args.host}")
    print(f" -> Docs Swagger:  http://localhost:{args.port}/docs")
    print(f" -> Health:        http://localhost:{args.port}/health")
    print("=" * 65)

    uvicorn.run(
        "main:app",
        host=args.host,
        port=args.port,
        reload=args.reload,
        log_level="info"
    )


if __name__ == "__main__":
    main()
