#!/usr/bin/env bash
# ============================================================================
# Doez CBS — Start All Microservices, External Services & API Gateway (Linux/macOS)
# Usage:
#   ./start_all_services.sh
#   ./start_all_services.sh --with-frontend
# ============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
LOGS_DIR="$BACKEND_DIR/logs/microservices"
PID_FILE="$ROOT_DIR/.all_services.pids"
PYTHON_BIN="${PYTHON_BIN:-python3}"

if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
  PYTHON_BIN="python"
fi

mkdir -p "$LOGS_DIR"
: > "$PID_FILE"

start_svc() {
  local name="$1"
  local workdir="$2"
  local role="$3"
  local module="$4"
  local port="$5"

  (
    cd "$workdir"
    SERVICE_ROLE="$role" "$PYTHON_BIN" -m uvicorn "$module" --host 0.0.0.0 --port "$port" \
      > "$LOGS_DIR/${name}.out.log" 2> "$LOGS_DIR/${name}.err.log" &
    echo "$!" >> "$PID_FILE"
  )
  echo "Started $name on port $port"
}

echo "[Doez CBS] Starting all microservices..."

start_svc "identity"  "$BACKEND_DIR" "identity"  "services.identity_service:app"  8001
start_svc "accounts"  "$BACKEND_DIR" "accounts"  "services.accounts_service:app"  8002
start_svc "ledger"    "$BACKEND_DIR" "ledger"    "services.ledger_service:app"    8003
start_svc "loans"     "$BACKEND_DIR" "loans"     "services.loans_service:app"     8004
start_svc "assets"    "$BACKEND_DIR" "assets"    "services.assets_service:app"    8006
start_svc "payments"  "$BACKEND_DIR" "payments"  "services.payments_service:app"  8007
start_svc "reporting" "$BACKEND_DIR" "reporting" "services.reporting_service:app" 8009

if [[ -f "$ROOT_DIR/doez_license_engine/main.py" ]]; then
  start_svc "license" "$ROOT_DIR/doez_license_engine" "license" "main:app" 8005
fi

if [[ -f "$ROOT_DIR/momo_service/main.py" ]]; then
  start_svc "momo" "$ROOT_DIR/momo_service" "momo" "main:app" 8008
fi

start_svc "gateway" "$BACKEND_DIR" "gateway" "gateway:app" 8000

if [[ "${1:-}" == "--with-frontend" ]] && [[ -f "$ROOT_DIR/frontend/doez/package.json" ]]; then
  (
    cd "$ROOT_DIR/frontend/doez"
    npm run dev > "$LOGS_DIR/frontend.out.log" 2> "$LOGS_DIR/frontend.err.log" &
    echo "$!" >> "$PID_FILE"
  )
  echo "Started frontend dev server on port 5173"
fi

echo ""
echo "[Doez CBS] All services launched:"
echo "  - API Gateway : http://127.0.0.1:8000/api/v1/health"
echo "  - Identity    : http://127.0.0.1:8001/health"
echo "  - Accounts    : http://127.0.0.1:8002/health"
echo "  - Ledger      : http://127.0.0.1:8003/health"
echo "  - Loans       : http://127.0.0.1:8004/health"
echo "  - License     : http://127.0.0.1:8005/health"
echo "  - Assets      : http://127.0.0.1:8006/health"
echo "  - Payments    : http://127.0.0.1:8007/health"
echo "  - MoMo        : http://127.0.0.1:8008/health"
echo "  - Reporting   : http://127.0.0.1:8009/health"
echo ""
echo "Logs: $LOGS_DIR"
echo "To stop all services, run: ./stop_all_services.sh"
