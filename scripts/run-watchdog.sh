#!/bin/sh
# Zero-leak in-place launcher for Model Watchdog (retains 0755 under scripts/ in Marketplace bundles).
# - Fast path: immediately replaces /bin/sh via `exec` (0 wrapper processes, identical PPID).
# - GitHub / Marketplace install fallback: when bin/watchdog is not pre-bundled in read-only PLUGIN_ROOT,
#   MCP startup atomically bootstraps a SHA-256-verified release binary into writable PLUGIN_DATA/bin/.
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
ROOT_DIR="${PLUGIN_ROOT:-$(dirname "$SCRIPT_DIR")}"
VERSION=""
if [ -f "${ROOT_DIR}/plugin.json" ]; then
  VERSION="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "${ROOT_DIR}/plugin.json" 2>/dev/null | head -n 1)"
fi
[ -z "$VERSION" ] && VERSION="1.3.2"
REPO="threadshare/antigravity-model-watchdog"

if [ -x "${ROOT_DIR}/bin/watchdog" ]; then
  exec "${ROOT_DIR}/bin/watchdog" "$@"
fi

DATA_DIR="${PLUGIN_DATA:-${HOME}/.gemini/antigravity/plugin_data/model-watchdog}"
for arg in "$@"; do
  case "$arg" in
    --data-dir=*) DATA_DIR="${arg#--data-dir=}" ;;
    --data_dir=*) DATA_DIR="${arg#--data_dir=}" ;;
  esac
done

UNAME_S="$(uname -s 2>/dev/null || echo unknown)"
UNAME_M="$(uname -m 2>/dev/null || echo unknown)"
case "$UNAME_S" in
  Darwin) GOOS="darwin" ;;
  Linux)  GOOS="linux" ;;
  *)      GOOS="unknown" ;;
esac
case "$UNAME_M" in
  arm64|aarch64) GOARCH="arm64" ;;
  x86_64|amd64)  GOARCH="amd64" ;;
  *)             GOARCH="unknown" ;;
esac

CACHE_BIN="${DATA_DIR}/bin/watchdog-${VERSION}-${GOOS}-${GOARCH}"
if [ -x "$CACHE_BIN" ]; then
  exec "$CACHE_BIN" "$@"
fi

# If bundled bin/watchdog exists without +x (e.g. unpacked 0644 inside read-only bundle), copy to writable DATA_DIR
if [ -f "${ROOT_DIR}/bin/watchdog" ]; then
  mkdir -p "${DATA_DIR}/bin"
  TMP_COPY="${DATA_DIR}/bin/.wd_copy.$$"
  cp "${ROOT_DIR}/bin/watchdog" "$TMP_COPY"
  chmod +x "$TMP_COPY"
  mv -f "$TMP_COPY" "$CACHE_BIN"
  exec "$CACHE_BIN" "$@"
fi

# Synchronous 5s hooks must never block on first-run download/compile; fail open cleanly until MCP finishes bootstrap.
if [ "${1:-}" = "hook" ] || [ "${1:-}" = "--hook" ] || [ $# -eq 0 ]; then
  printf '{}\n'
  exit 0
fi

if [ "$GOOS" = "unknown" ] || [ "$GOARCH" = "unknown" ]; then
  echo "Model Watchdog: unsupported platform ${UNAME_S}/${UNAME_M}" >&2
  exit 1
fi

mkdir -p "${DATA_DIR}/bin"
LOCK_DIR="${DATA_DIR}/bin/.bootstrap.lock"
if [ -d "$LOCK_DIR" ]; then
  find "$LOCK_DIR" -maxdepth 0 -mmin +2 -exec rmdir {} \; 2>/dev/null || true
fi
TMP_STAGE=""
cleanup() {
  if [ -n "$TMP_STAGE" ] && [ -d "$TMP_STAGE" ]; then
    rm -rf "$TMP_STAGE"
  fi
  rmdir "$LOCK_DIR" 2>/dev/null || true
}

if mkdir "$LOCK_DIR" 2>/dev/null; then
  trap cleanup EXIT INT TERM HUP
  ARCHIVE="antigravity-model-watchdog-${GOOS}-${GOARCH}.tar.gz"
  BASE_URL="https://github.com/${REPO}/releases/download/v${VERSION}"
  TMP_STAGE="$(mktemp -d "${DATA_DIR}/bin/.stage.XXXXXX")"

  if command -v curl >/dev/null 2>&1 && \
     curl -fsSL --connect-timeout 5 --max-time 45 "${BASE_URL}/${ARCHIVE}" -o "${TMP_STAGE}/${ARCHIVE}" 2>/dev/null && \
     curl -fsSL --connect-timeout 5 --max-time 15 "${BASE_URL}/SHA256SUMS" -o "${TMP_STAGE}/SHA256SUMS" 2>/dev/null; then
    EXPECTED="$(awk -v f="${ARCHIVE}" '$2 == f || $2 == "*"f {print $1; exit}' "${TMP_STAGE}/SHA256SUMS")"
    ACTUAL=""
    if command -v shasum >/dev/null 2>&1; then
      ACTUAL="$(shasum -a 256 "${TMP_STAGE}/${ARCHIVE}" | awk '{print $1}')"
    elif command -v sha256sum >/dev/null 2>&1; then
      ACTUAL="$(sha256sum "${TMP_STAGE}/${ARCHIVE}" | awk '{print $1}')"
    fi
    if [ -n "$EXPECTED" ] && [ "$EXPECTED" = "$ACTUAL" ]; then
      tar -xzf "${TMP_STAGE}/${ARCHIVE}" -C "${TMP_STAGE}"
      chmod +x "${TMP_STAGE}/model-watchdog/bin/watchdog"
      if [ "$GOOS" = "darwin" ] && command -v xattr >/dev/null 2>&1; then
        xattr -d com.apple.quarantine "${TMP_STAGE}/model-watchdog/bin/watchdog" 2>/dev/null || true
      fi
      mv -f "${TMP_STAGE}/model-watchdog/bin/watchdog" "$CACHE_BIN"
    fi
  fi

  if [ ! -x "$CACHE_BIN" ] && [ -f "${ROOT_DIR}/go.mod" ] && command -v go >/dev/null 2>&1; then
    (
      cd "$ROOT_DIR"
      CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X main.watchdogVersion=${VERSION}" -o "${TMP_STAGE}/watchdog" ./cmd/watchdog
    )
    chmod +x "${TMP_STAGE}/watchdog"
    mv -f "${TMP_STAGE}/watchdog" "$CACHE_BIN"
  fi

  rm -rf "$TMP_STAGE"
  TMP_STAGE=""
  rmdir "$LOCK_DIR" 2>/dev/null || true
  trap - EXIT INT TERM HUP
else
  # Another startup is currently bootstrapping; wait briefly for it to land
  WAITED=0
  while [ ! -x "$CACHE_BIN" ] && [ "$WAITED" -lt 30 ]; do
    sleep 1
    WAITED=$((WAITED + 1))
  done
fi

if [ -x "$CACHE_BIN" ]; then
  exec "$CACHE_BIN" "$@"
fi

echo "Model Watchdog: binary not found and automatic bootstrap failed (run install.sh or check network/Go)." >&2
exit 1
