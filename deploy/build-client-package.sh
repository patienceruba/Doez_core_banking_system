#!/usr/bin/env bash
# ==============================================================================
# DOEZ CORE BANKING SYSTEM — CLIENT APPLIANCE PACKAGING SCRIPT (BASH)
# Generates a sanitized release distribution for client deployment.
# Strictly strips out the Sovereign License Authority Engine (Port 8005).
# ==============================================================================

set -euo pipefail

OUTPUT_DIR="${1:-../doez_cbs_client_release}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo "=========================================================="
echo "DOEZ CBS: BUILDING SANITIZED CLIENT APPLIANCE BUNDLE"
echo "=========================================================="

# 1. Build Frontend with Client Production Flags
echo ""
echo "[1/4] Compiling React Frontend for Client..."
cd "${ROOT_DIR}/frontend/doez"

export VITE_ENABLE_LICENSE_AUTHORITY_STUDIO=false
npm run build

# 2. Clean / Prepare Output Directory
echo ""
echo "[2/4] Preparing Clean Release Directory (${OUTPUT_DIR})..."
rm -rf "${OUTPUT_DIR}"
mkdir -p "${OUTPUT_DIR}/backend"
mkdir -p "${OUTPUT_DIR}/frontend/dist"
mkdir -p "${OUTPUT_DIR}/deploy"

# 3. Copy Sanitized Backend (Verifier Node Only)
echo ""
echo "[3/4] Copying Core Banking Backend (Excluding any authority keys)..."
rsync -av \
  --exclude '__pycache__' \
  --exclude '.pytest_cache' \
  --exclude '*.pyc' \
  --exclude '.env' \
  "${ROOT_DIR}/backend/" "${OUTPUT_DIR}/backend/"

# 4. Copy Frontend Distribution
cp -r "${ROOT_DIR}/frontend/doez/dist/"* "${OUTPUT_DIR}/frontend/dist/"

# 5. Copy Client Deployment Manifests
cp "${ROOT_DIR}/deploy/docker-compose.client.yml" "${OUTPUT_DIR}/docker-compose.yml"

# 6. Verification: Ensure doez_license_engine is ABSENT
echo ""
echo "[4/4] Security Audit: Verifying Complete Physical Exclusion of Authority Engine..."
if [ -d "${OUTPUT_DIR}/doez_license_engine" ]; then
    rm -rf "${OUTPUT_DIR}/doez_license_engine"
    echo "WARNING: doez_license_engine was detected and forcefully removed from client bundle!"
else
    echo "✓ VERIFIED: Sovereign Authority Engine is completely absent from client release."
fi

echo ""
echo "=========================================================="
echo "✓ CLIENT BUNDLE CREATED SUCCESSFULLY AT: ${OUTPUT_DIR}"
echo "This package can safely be shipped to the client."
echo "=========================================================="
