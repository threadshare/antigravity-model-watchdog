#!/usr/bin/env bash
# Installs Antigravity Model Watchdog on macOS / Linux into:
#   ~/.gemini/config/plugins/model-watchdog
#
# Supports two modes automatically:
#   1. Prebuilt zero-Go install (via `curl -fsSL .../install.sh | bash` or when Go is absent)
#   2. Local source build (when run from a cloned checkout with Go installed)
set -euo pipefail

REPO="threadshare/antigravity-model-watchdog"
DEST_DIR="${ANTIGRAVITY_PLUGIN_DEST:-${HOME}/.gemini/config/plugins/model-watchdog}"
MODE="auto"       # auto | prebuilt | source
RELEASE_TAG="latest"

while [ $# -gt 0 ]; do
  case "$1" in
    --prebuilt)
      MODE="prebuilt"
      shift
      ;;
    --from-source)
      MODE="source"
      shift
      ;;
    --version)
      RELEASE_TAG="${2:-latest}"
      shift 2
      ;;
    *)
      echo "Unknown option: $1 (supported: --prebuilt, --from-source, --version <tag>)" >&2
      exit 1
      ;;
  esac
done

find_go() {
  if command -v go >/dev/null 2>&1; then
    return 0
  fi
  for p in "${HOME}/.local/bin" "/usr/local/go/bin" "/opt/homebrew/bin"; do
    if [ -x "${p}/go" ]; then
      export PATH="${p}:${PATH}"
      return 0
    fi
  done
  return 1
}

find_bun() {
  if command -v bun >/dev/null 2>&1; then
    echo "bun"
    return 0
  fi
  if [ -x "${HOME}/.bun/bin/bun" ]; then
    echo "${HOME}/.bun/bin/bun"
    return 0
  fi
  return 1
}

SRC_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  CAND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  if [ -f "${CAND_DIR}/go.mod" ] && [ -d "${CAND_DIR}/cmd/watchdog" ]; then
    SRC_DIR="${CAND_DIR}"
  fi
fi

if [ "${MODE}" = "auto" ]; then
  if [ -n "${SRC_DIR}" ] && find_go; then
    MODE="source"
  else
    MODE="prebuilt"
  fi
fi

install_from_source() {
  if [ -z "${SRC_DIR}" ]; then
    echo "Error: --from-source requires running install.sh from a repository checkout." >&2
    exit 1
  fi
  if ! find_go; then
    echo "Error: Go toolchain not found on PATH." >&2
    exit 1
  fi

  if BUN_BIN="$(find_bun)"; then
    (
      cd "${SRC_DIR}/ui"
      if [ ! -d "node_modules" ]; then
        "${BUN_BIN}" install --frozen-lockfile
      fi
      "${BUN_BIN}" run build.mjs
    )
  fi

  echo "[1/4] Running Go unit & zero-process-leak verification tests..."
  (
    cd "${SRC_DIR}"
    go test ./cmd/watchdog -v
  )

  echo "[2/4] Compiling static native watchdog binary (atomic swap against ETXTBSY)..."
  mkdir -p "${DEST_DIR}/bin" "${DEST_DIR}/scripts" "${DEST_DIR}/assets" "${DEST_DIR}/skills/model-watchdog" "${DEST_DIR}/rules.d"
  TMP_BIN="${DEST_DIR}/bin/.watchdog.tmp.$$"
  SEMVER="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "${SRC_DIR}/plugin.json" | head -n 1)"
  (
    cd "${SRC_DIR}"
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X main.watchdogVersion=${SEMVER:-1.3.2}" -o "${TMP_BIN}" ./cmd/watchdog
  )
  chmod +x "${TMP_BIN}"
  mv -f "${TMP_BIN}" "${DEST_DIR}/bin/watchdog"

  echo "[3/4] Staging Antigravity plugin bundle to ${DEST_DIR}..."
  rm -rf "${DEST_DIR}/model-watchdog"
  cp "${SRC_DIR}/plugin.json" "${DEST_DIR}/plugin.json"
  cp "${SRC_DIR}/hooks.json" "${DEST_DIR}/hooks.json"
  cp "${SRC_DIR}/mcp_config.json" "${DEST_DIR}/mcp_config.json"
  cp "${SRC_DIR}/scripts/run-watchdog.sh" "${DEST_DIR}/scripts/run-watchdog.sh"
  cp "${SRC_DIR}/scripts/run-watchdog.ps1" "${DEST_DIR}/scripts/run-watchdog.ps1"
  chmod +x "${DEST_DIR}/scripts/run-watchdog.sh"
  cp "${SRC_DIR}/LICENSE" "${DEST_DIR}/LICENSE"
  cp "${SRC_DIR}/README.md" "${DEST_DIR}/README.md"
  cp "${SRC_DIR}/README.zh-CN.md" "${DEST_DIR}/README.zh-CN.md"
  cp "${SRC_DIR}/assets/"*.svg "${DEST_DIR}/assets/"
  [ -f "${SRC_DIR}/assets/logo.png" ] && cp "${SRC_DIR}/assets/logo.png" "${DEST_DIR}/assets/logo.png"
  cp "${SRC_DIR}/skills/model-watchdog/SKILL.md" "${DEST_DIR}/skills/model-watchdog/SKILL.md"
  if [ -d "${SRC_DIR}/rules.d" ]; then
    cp -R "${SRC_DIR}/rules.d/." "${DEST_DIR}/rules.d/"
  fi
}

install_from_prebuilt() {
  UNAME_S="$(uname -s)"
  UNAME_M="$(uname -m)"

  case "${UNAME_S}" in
    Darwin) GOOS="darwin" ;;
    Linux)  GOOS="linux" ;;
    *)
      echo "Error: Unsupported OS '${UNAME_S}' for install.sh (use install.ps1 on Windows)." >&2
      exit 1
      ;;
  esac

  case "${UNAME_M}" in
    arm64|aarch64) GOARCH="arm64" ;;
    x86_64|amd64)  GOARCH="amd64" ;;
    *)
      echo "Error: Unsupported CPU architecture '${UNAME_M}'." >&2
      exit 1
      ;;
  esac

  ARCHIVE="antigravity-model-watchdog-${GOOS}-${GOARCH}.tar.gz"
  if [ "${RELEASE_TAG}" = "latest" ]; then
    BASE_URL="https://github.com/${REPO}/releases/latest/download"
  else
    BASE_URL="https://github.com/${REPO}/releases/download/${RELEASE_TAG}"
  fi

  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "${TMP_DIR}"' EXIT

  echo "[1/4] Downloading prebuilt ${GOOS}/${GOARCH} plugin bundle (${RELEASE_TAG})..."
  curl -fsSL "${BASE_URL}/${ARCHIVE}" -o "${TMP_DIR}/${ARCHIVE}"
  curl -fsSL "${BASE_URL}/SHA256SUMS" -o "${TMP_DIR}/SHA256SUMS"

  echo "[2/4] Verifying SHA-256 checksum..."
  EXPECTED_HASH="$(awk -v f="${ARCHIVE}" '$2 == f || $2 == "*"f {print $1; exit}' "${TMP_DIR}/SHA256SUMS")"
  if [ -z "${EXPECTED_HASH}" ]; then
    echo "Error: ${ARCHIVE} not found in SHA256SUMS." >&2
    exit 1
  fi
  if command -v shasum >/dev/null 2>&1; then
    ACTUAL_HASH="$(shasum -a 256 "${TMP_DIR}/${ARCHIVE}" | awk '{print $1}')"
  elif command -v sha256sum >/dev/null 2>&1; then
    ACTUAL_HASH="$(sha256sum "${TMP_DIR}/${ARCHIVE}" | awk '{print $1}')"
  else
    echo "Error: Neither shasum nor sha256sum found to verify archive integrity." >&2
    exit 1
  fi
  if [ "${EXPECTED_HASH}" != "${ACTUAL_HASH}" ]; then
    echo "Error: SHA-256 mismatch! Expected ${EXPECTED_HASH}, got ${ACTUAL_HASH}." >&2
    exit 1
  fi

  echo "[3/4] Extracting plugin bundle to ${DEST_DIR}..."
  rm -rf "${DEST_DIR}/model-watchdog"
  mkdir -p "${TMP_DIR}/extract" "$(dirname "${DEST_DIR}")" "${DEST_DIR}/bin"
  tar -xzf "${TMP_DIR}/${ARCHIVE}" -C "${TMP_DIR}/extract"
  # Atomic binary swap so an active `watchdog mcp` process never hits ETXTBSY on Linux
  TMP_BIN="${DEST_DIR}/bin/.watchdog.tmp.$$"
  cp "${TMP_DIR}/extract/model-watchdog/bin/watchdog" "${TMP_BIN}"
  chmod +x "${TMP_BIN}"
  rm -f "${TMP_DIR}/extract/model-watchdog/bin/watchdog"
  cp -R "${TMP_DIR}/extract/model-watchdog/." "${DEST_DIR}/"
  mv -f "${TMP_BIN}" "${DEST_DIR}/bin/watchdog"
  chmod +x "${DEST_DIR}/scripts/run-watchdog.sh" 2>/dev/null || true
  if [ "${GOOS}" = "darwin" ] && command -v xattr >/dev/null 2>&1; then
    xattr -d com.apple.quarantine "${DEST_DIR}/bin/watchdog" 2>/dev/null || true
  fi
}

if [ "${MODE}" = "source" ]; then
  install_from_source
else
  install_from_prebuilt
fi

echo "[4/4] Running live self-check (status & probe)..."
"${DEST_DIR}/bin/watchdog" status

echo ""
echo "Installed Model Watchdog to ${DEST_DIR}"
echo "Antigravity discovers global plugins automatically (open 'Model Watchdog' from the sidebar or side-pane '+' menu)."
