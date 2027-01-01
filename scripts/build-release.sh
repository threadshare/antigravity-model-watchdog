#!/usr/bin/env bash
# Builds 6 cross-platform static prebuilt release bundles (macOS/Linux/Windows x amd64/arm64)
# plus SHA256SUMS into ./dist/ without tarbombs or macOS AppleDouble (._*) metadata pollution.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="${1:-v$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "${ROOT_DIR}/plugin.json" | head -n 1)}"
SEMVER="${VERSION#v}"
DIST_DIR="${ROOT_DIR}/dist"
PLUGIN_DIR_NAME="model-watchdog"

if command -v bun >/dev/null 2>&1; then
  (cd "${ROOT_DIR}/ui" && ([ -d node_modules ] || bun install --frozen-lockfile) && bun run build.mjs)
elif [ -x "${HOME}/.bun/bin/bun" ]; then
  (cd "${ROOT_DIR}/ui" && ([ -d node_modules ] || "${HOME}/.bun/bin/bun" install --frozen-lockfile) && "${HOME}/.bun/bin/bun" run build.mjs)
fi

rm -rf "${DIST_DIR}"
mkdir -p "${DIST_DIR}"

TARGETS=(
  "darwin arm64 tar.gz"
  "darwin amd64 tar.gz"
  "linux amd64 tar.gz"
  "linux arm64 tar.gz"
  "windows amd64 zip"
  "windows arm64 zip"
)

write_windows_configs() {
  local stage_dir="$1"
  cat > "${stage_dir}/hooks.json" <<'JSON'
{
  "model-watchdog-session": {
    "SessionStart": [
      {
        "type": "command",
        "command": ".\\bin\\watchdog.exe hook",
        "timeout": 5
      }
    ]
  },
  "model-watchdog-pre-invocation": {
    "PreInvocation": [
      {
        "type": "command",
        "command": ".\\bin\\watchdog.exe hook",
        "timeout": 5
      }
    ]
  },
  "model-watchdog-post-invocation": {
    "PostInvocation": [
      {
        "type": "command",
        "command": ".\\bin\\watchdog.exe hook",
        "timeout": 5
      }
    ]
  },
  "model-watchdog-pre-tool": {
    "PreToolUse": [
      {
        "matcher": "invoke_subagent|run_command|swarm|run_workflow|read_file|view_file|view_code_item|view_file_outline|write_file|write_to_file|edit_file|replace_file_content|multi_replace_file_content",
        "hooks": [
          {
            "type": "command",
            "command": ".\\bin\\watchdog.exe hook",
            "timeout": 5
          }
        ]
      }
    ]
  },
  "model-watchdog-stop": {
    "Stop": [
      {
        "type": "command",
        "command": ".\\bin\\watchdog.exe hook",
        "timeout": 5
      }
    ]
  }
}
JSON

  cat > "${stage_dir}/mcp_config.json" <<'JSON'
{
  "mcpServers": {
    "watchdog": {
      "command": "powershell.exe",
      "args": [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        "${PLUGIN_ROOT}/scripts/run-watchdog.ps1",
        "mcp",
        "--data-dir=${PLUGIN_DATA}"
      ]
    }
  }
}
JSON
}

for entry in "${TARGETS[@]}"; do
  read -r GOOS GOARCH EXT <<< "${entry}"
  STAGE_ROOT="$(mktemp -d)"
  STAGE="${STAGE_ROOT}/${PLUGIN_DIR_NAME}"
  mkdir -p "${STAGE}/bin" "${STAGE}/scripts" "${STAGE}/assets" "${STAGE}/skills/model-watchdog" "${STAGE}/rules.d"

  BIN_NAME="watchdog"
  if [ "${GOOS}" = "windows" ]; then
    BIN_NAME="watchdog.exe"
  fi

  echo "Building ${GOOS}/${GOARCH} (${VERSION})..."
  (
    cd "${ROOT_DIR}"
    CGO_ENABLED=0 GOOS="${GOOS}" GOARCH="${GOARCH}" \
      go build -trimpath -ldflags="-s -w -X main.watchdogVersion=${SEMVER}" -o "${STAGE}/bin/${BIN_NAME}" ./cmd/watchdog
  )

  cp "${ROOT_DIR}/plugin.json" "${STAGE}/plugin.json"
  cp "${ROOT_DIR}/scripts/run-watchdog.sh" "${STAGE}/scripts/run-watchdog.sh"
  cp "${ROOT_DIR}/scripts/run-watchdog.ps1" "${STAGE}/scripts/run-watchdog.ps1"
  chmod +x "${STAGE}/scripts/run-watchdog.sh"
  cp "${ROOT_DIR}/LICENSE" "${STAGE}/LICENSE"
  cp "${ROOT_DIR}/README.md" "${STAGE}/README.md"
  cp "${ROOT_DIR}/README.zh-CN.md" "${STAGE}/README.zh-CN.md"
  cp "${ROOT_DIR}/assets/"*.svg "${STAGE}/assets/"
  cp "${ROOT_DIR}/assets/logo.png" "${STAGE}/assets/logo.png"
  cp "${ROOT_DIR}/skills/model-watchdog/SKILL.md" "${STAGE}/skills/model-watchdog/SKILL.md"
  if [ -d "${ROOT_DIR}/rules.d" ]; then
    cp -R "${ROOT_DIR}/rules.d/." "${STAGE}/rules.d/"
  fi

  if [ "${GOOS}" = "windows" ]; then
    write_windows_configs "${STAGE}"
  else
    chmod +x "${STAGE}/bin/${BIN_NAME}"
    cp "${ROOT_DIR}/hooks.json" "${STAGE}/hooks.json"
    cp "${ROOT_DIR}/mcp_config.json" "${STAGE}/mcp_config.json"
  fi

  ARCHIVE_NAME="antigravity-model-watchdog-${GOOS}-${GOARCH}.${EXT}"
  if [ "${EXT}" = "tar.gz" ]; then
    COPYFILE_DISABLE=1 tar -C "${STAGE_ROOT}" -czf "${DIST_DIR}/${ARCHIVE_NAME}" "${PLUGIN_DIR_NAME}"
  else
    (cd "${STAGE_ROOT}" && zip -qr "${DIST_DIR}/${ARCHIVE_NAME}" "${PLUGIN_DIR_NAME}")
  fi

  rm -rf "${STAGE_ROOT}"
done

(
  cd "${DIST_DIR}"
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 antigravity-model-watchdog-* > SHA256SUMS
  else
    sha256sum antigravity-model-watchdog-* > SHA256SUMS
  fi
)

echo "Built 6 release archives + SHA256SUMS in ${DIST_DIR}:"
cat "${DIST_DIR}/SHA256SUMS"
