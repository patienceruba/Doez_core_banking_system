#!/bin/bash
# ==============================================================================
# DOEZ Core Banking System (CBS) - Debian (.deb) Package Builder
# Builds encrypted binary .deb distribution
# ==============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "======================================================================"
echo " Building Encrypted Debian Package for DOEZ CBS..."
echo "======================================================================"

# 1. Build Frontend if node is available
if command -v npm &> /dev/null; then
    echo " -> Building Vite React Frontend..."
    cd "$ROOT_DIR/frontend/doez"
    if [ ! -d "node_modules" ]; then
        npm ci || npm install
    fi
    npm run build
fi

# 2. Run the Python encrypted packaging engine
cd "$ROOT_DIR"
python3 "$SCRIPT_DIR/build_deb.py"
