#!/bin/bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if [ "${1:-}" != "--execute" ]; then
  echo "Dry run: would build and upload fre.market."
  echo "Execute only after launch approval: ./deploy.sh --execute"
  exit 0
fi

load_build_env() {
  # Preserve explicitly supplied CI/runtime values. Local files, when present,
  # remain the convenient source for operator-run deployments.
  set -a
  [ -f "$ROOT_DIR/.env" ] && . "$ROOT_DIR/.env"
  [ -f "$ROOT_DIR/.env.local" ] && . "$ROOT_DIR/.env.local"
  set +a
}

echo "Building fre.market production bundle..."
load_build_env
npm run verify:release
npm test
contract_python="${FRE_MARKET_CONTRACT_PYTHON:-$ROOT_DIR/contracts/.venv/bin/python}"
if [ ! -x "$contract_python" ]; then
  echo "Missing isolated contract verifier. Run: python3 -m venv contracts/.venv && contracts/.venv/bin/pip install -r contracts/requirements.txt" >&2
  exit 1
fi
"$contract_python" contracts/verify_fractional_market.py
npm run build
npm run verify:release-artifacts

echo "Uploading to the explicitly configured fre.market FTP target..."
"$ROOT_DIR/deploy-ftp.sh" --execute

echo "Deploy complete: https://fre.market"
