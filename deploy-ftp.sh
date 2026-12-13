#!/bin/bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
EXECUTE=false
[ "${1:-}" = "--execute" ] && EXECUTE=true

if [ "$EXECUTE" != true ]; then
  echo "Dry run only. Upload requires: ./deploy-ftp.sh --execute" >&2
  exit 0
fi

: "${FRE_MARKET_FTP_HOST:?FRE_MARKET_FTP_HOST is required}"
: "${FRE_MARKET_FTP_IP:?FRE_MARKET_FTP_IP is required}"
: "${FRE_MARKET_FTP_USER:?FRE_MARKET_FTP_USER is required}"
: "${FRE_MARKET_FTP_PW:?FRE_MARKET_FTP_PW is required}"
FRE_MARKET_FTP_PATH="${FRE_MARKET_FTP_PATH:-public_html}"

cd "$ROOT_DIR/dist"
while IFS= read -r -d '' file; do
  clean_file="${file#./}"
  echo "Uploading $clean_file..."
  curl --fail --silent --show-error --ssl-reqd --ftp-create-dirs \
    --user "${FRE_MARKET_FTP_USER}:${FRE_MARKET_FTP_PW}" \
    --resolve "${FRE_MARKET_FTP_HOST}:21:${FRE_MARKET_FTP_IP}" \
    -T "$file" \
    "ftp://${FRE_MARKET_FTP_HOST}/${FRE_MARKET_FTP_PATH}/${clean_file}" >/dev/null
done < <(find . -type f -print0)

echo "fre.market upload complete. No remote files were deleted."
