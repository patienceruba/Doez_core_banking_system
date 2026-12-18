#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="$ROOT_DIR/.all_services.pids"

if [[ -f "$PID_FILE" ]]; then
  while IFS= read -r pid; do
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      echo "Stopped PID $pid"
    fi
  done < "$PID_FILE"
  rm -f "$PID_FILE"
fi

echo "[Doez CBS] All tracked services stopped."
