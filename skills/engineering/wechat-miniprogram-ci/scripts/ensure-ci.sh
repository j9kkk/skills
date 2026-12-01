#!/usr/bin/env bash
# Ensure miniprogram-ci is installed in a persistent user directory (~/.local/lib/mp-ci).
#
# Usage:
#   bash ensure-ci.sh                  # check; auto-install if missing
#   bash ensure-ci.sh --check          # check only (exit 1 if missing)
#   bash ensure-ci.sh --upgrade        # install/upgrade latest miniprogram-ci
#   bash ensure-ci.sh --cn             # use npmmirror.com registry
#   bash ensure-ci.sh --registry <url> # custom npm registry
set -euo pipefail

MP_CI_HOME="${MP_CI_HOME:-$HOME/.local/lib/mp-ci}"
CHECK_ONLY=0
UPGRADE=0
REGISTRY="${NPM_REGISTRY:-}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --check) CHECK_ONLY=1 ;;
    --upgrade|--reinstall) UPGRADE=1 ;;
    --cn) REGISTRY="https://registry.npmmirror.com" ;;
    --registry)
      REGISTRY="${2:-}"
      shift
      ;;
    -h|--help)
      echo "Usage: bash ensure-ci.sh [--check] [--upgrade] [--cn] [--registry <url>]"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
  shift
done

if ! command -v node >/dev/null 2>&1; then
  echo "[ensure-ci] ERROR: Node.js not found. Please install Node.js >= 18 first." >&2
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "[ensure-ci] ERROR: Node.js >= 18 is required (current: $(node -v))." >&2
  exit 1
fi

resolve_existing() {
  node -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const candidates = [
      process.env.MP_CI_PATH,
      path.join(process.env.MP_CI_HOME || "", "node_modules", "miniprogram-ci"),
    ].filter(Boolean);
    for (const c of candidates) {
      if (fs.existsSync(path.join(c, "package.json"))) {
        const pkg = JSON.parse(fs.readFileSync(path.join(c, "package.json"), "utf8"));
        console.log(JSON.stringify({ ok: true, path: c, version: pkg.version || "unknown" }));
        process.exit(0);
      }
    }
    process.exit(1);
  '
}

if [ "$UPGRADE" -eq 0 ] && MP_CI_HOME="$MP_CI_HOME" resolve_existing 2>/dev/null; then
  exit 0
fi

if [ "$CHECK_ONLY" -eq 1 ]; then
  echo "[ensure-ci] miniprogram-ci not installed under $MP_CI_HOME" >&2
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "[ensure-ci] ERROR: npm not found." >&2
  exit 1
fi

echo "[ensure-ci] Installing miniprogram-ci into $MP_CI_HOME ..." >&2
mkdir -p "$MP_CI_HOME"
if [ ! -f "$MP_CI_HOME/package.json" ]; then
  cat <<'EOF' > "$MP_CI_HOME/package.json"
{
  "name": "wechat-miniprogram-ci-runtime",
  "private": true,
  "version": "1.0.0"
}
EOF
fi

EXTRA_FLAGS=(--no-audit --no-fund)
# Some hardened npm 12+ setups disable remote fetches unless --allow-remote=all is passed.
ALLOW_REMOTE_VAL="$(npm config get allow-remote 2>/dev/null || true)"
if [ "$ALLOW_REMOTE_VAL" = "none" ]; then
  EXTRA_FLAGS+=(--allow-remote=all)
fi

install_with_registry() {
  local reg="$1"
  if [ -n "$reg" ]; then
    (cd "$MP_CI_HOME" && npm install miniprogram-ci@latest "${EXTRA_FLAGS[@]}" --registry="$reg")
  else
    (cd "$MP_CI_HOME" && npm install miniprogram-ci@latest "${EXTRA_FLAGS[@]}")
  fi
}

if ! install_with_registry "$REGISTRY" >&2; then
  if [ -z "$REGISTRY" ]; then
    echo "[ensure-ci] Default registry failed, retrying with https://registry.npmmirror.com ..." >&2
    install_with_registry "https://registry.npmmirror.com" >&2
  else
    echo "[ensure-ci] ERROR: Failed to install miniprogram-ci." >&2
    exit 1
  fi
fi

MP_CI_HOME="$MP_CI_HOME" resolve_existing
