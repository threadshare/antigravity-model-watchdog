# Installs Antigravity Model Watchdog on Windows into:
#   %USERPROFILE%\.gemini\config\plugins\model-watchdog
#
# Supports both zero-Go prebuilt installation (`irm .../install.ps1 | iex`)
# and local source builds (`.\install.ps1 -FromSource`).
param(
  [switch]$Prebuilt,
  [switch]$FromSource,
  [string]$Version = "latest"
)

$ErrorActionPreference = "Stop"
$Repo = "threadshare/antigravity-model-watchdog"
$Dest = if ($env:ANTIGRAVITY_PLUGIN_DEST) {
  $env:ANTIGRAVITY_PLUGIN_DEST
} else {
  Join-Path $HOME ".gemini\config\plugins\model-watchdog"
}

$SrcDir = ""
if ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot "go.mod")) -and (Test-Path (Join-Path $PSScriptRoot "cmd\watchdog"))) {
  $SrcDir = $PSScriptRoot
}

$HasGo = $null -ne (Get-Command go -ErrorAction SilentlyContinue)
$Mode = "prebuilt"
if ($FromSource) {
  $Mode = "source"
} elseif ($Prebuilt) {
  $Mode = "prebuilt"
} elseif ($SrcDir -and $HasGo) {
  $Mode = "source"
}

function Prepare-WindowsBinarySwap([string]$TargetDir) {
  $BinDir = Join-Path $TargetDir "bin"
  New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
  $ExistingExe = Join-Path $BinDir "watchdog.exe"
  $OldExe = Join-Path $BinDir "watchdog.exe.old"
  if (Test-Path $OldExe) {
    Remove-Item -Force $OldExe -ErrorAction SilentlyContinue
  }
  if (Test-Path $ExistingExe) {
    try { Move-Item -Force $ExistingExe $OldExe -ErrorAction Stop } catch {}
  }
}

function Write-WindowsConfigs([string]$TargetDir) {
  $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  $HooksJson = @'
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
'@
  $McpJson = @'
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
'@
  [System.IO.File]::WriteAllText((Join-Path $TargetDir "hooks.json"), $HooksJson, $Utf8NoBom)
  [System.IO.File]::WriteAllText((Join-Path $TargetDir "mcp_config.json"), $McpJson, $Utf8NoBom)
}

if ($Mode -eq "source") {
  if (-not $SrcDir) { throw "-FromSource requires running install.ps1 from a cloned checkout." }
  if (-not $HasGo) { throw "Go toolchain not found on PATH." }

  $BunCmd = Get-Command bun -ErrorAction SilentlyContinue
  if ($BunCmd) {
    Push-Location (Join-Path $SrcDir "ui")
    try {
      if (-not (Test-Path "node_modules")) { & bun install --frozen-lockfile }
      & bun run build.mjs
    } finally {
      Pop-Location
    }
  }

  Write-Host "[1/4] Running Go unit & zero-process-leak verification tests..."
  Push-Location $SrcDir
  try {
    & go test ./cmd/watchdog -v
    if ($LASTEXITCODE -ne 0) { throw "go test failed" }

    Write-Host "[2/4] Compiling static Windows watchdog.exe (safe in-place rename upgrade)..."
    New-Item -ItemType Directory -Force -Path (Join-Path $Dest "bin"), (Join-Path $Dest "scripts"), (Join-Path $Dest "assets"), (Join-Path $Dest "skills\model-watchdog"), (Join-Path $Dest "rules.d") | Out-Null
    Prepare-WindowsBinarySwap $Dest
    $env:CGO_ENABLED = "0"
    $SemVer = (Get-Content (Join-Path $SrcDir "plugin.json") -Raw | ConvertFrom-Json).version
    & go build -trimpath -ldflags="-s -w -X main.watchdogVersion=$SemVer" -o (Join-Path $Dest "bin\watchdog.exe") ./cmd/watchdog
    if ($LASTEXITCODE -ne 0) { throw "go build failed" }
  } finally {
    Pop-Location
  }

  Write-Host "[3/4] Staging plugin bundle to $Dest..."
  if (Test-Path (Join-Path $Dest "model-watchdog")) { Remove-Item -Recurse -Force (Join-Path $Dest "model-watchdog") }
  Copy-Item -Force (Join-Path $SrcDir "plugin.json") (Join-Path $Dest "plugin.json")
  Copy-Item -Force (Join-Path $SrcDir "scripts\run-watchdog.ps1") (Join-Path $Dest "scripts\run-watchdog.ps1")
  Copy-Item -Force (Join-Path $SrcDir "scripts\run-watchdog.sh") (Join-Path $Dest "scripts\run-watchdog.sh")
  Copy-Item -Force (Join-Path $SrcDir "LICENSE") (Join-Path $Dest "LICENSE")
  Copy-Item -Force (Join-Path $SrcDir "README.md") (Join-Path $Dest "README.md")
  Copy-Item -Force (Join-Path $SrcDir "README.zh-CN.md") (Join-Path $Dest "README.zh-CN.md")
  Copy-Item -Force (Join-Path $SrcDir "assets\*.svg") (Join-Path $Dest "assets\")
  if (Test-Path (Join-Path $SrcDir "assets\logo.png")) {
    Copy-Item -Force (Join-Path $SrcDir "assets\logo.png") (Join-Path $Dest "assets\logo.png")
  }
  Copy-Item -Force (Join-Path $SrcDir "skills\model-watchdog\SKILL.md") (Join-Path $Dest "skills\model-watchdog\SKILL.md")
  if (Test-Path (Join-Path $SrcDir "rules.d\*")) {
    Copy-Item -Recurse -Force (Join-Path $SrcDir "rules.d\*") (Join-Path $Dest "rules.d\")
  }
  Write-WindowsConfigs $Dest
} else {
  $ArchRaw = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
  $Arch = switch -Regex ($ArchRaw) {
    "ARM64" { "arm64" }
    default { "amd64" }
  }
  $Archive = "antigravity-model-watchdog-windows-$Arch.zip"
  $BaseUrl = if ($Version -eq "latest") {
    "https://github.com/$Repo/releases/latest/download"
  } else {
    "https://github.com/$Repo/releases/download/$Version"
  }

  $TmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("ag-watchdog-" + [guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null
  try {
    $ZipPath = Join-Path $TmpDir $Archive
    $SumsPath = Join-Path $TmpDir "SHA256SUMS"
    Write-Host "[1/4] Downloading prebuilt windows/$Arch bundle ($Version)..."
    Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/$Archive" -OutFile $ZipPath
    Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/SHA256SUMS" -OutFile $SumsPath

    Write-Host "[2/4] Verifying SHA-256 checksum..."
    $Expected = ""
    foreach ($line in (Get-Content $SumsPath)) {
      $parts = $line -split "\s+", 2
      if ($parts.Length -eq 2 -and ($parts[1].TrimStart('*') -eq $Archive)) {
        $Expected = $parts[0].ToLowerInvariant()
        break
      }
    }
    if (-not $Expected) { throw "$Archive not found in SHA256SUMS" }
    $Actual = (Get-FileHash -Algorithm SHA256 -Path $ZipPath).Hash.ToLowerInvariant()
    if ($Actual -ne $Expected) { throw "SHA-256 mismatch! Expected $Expected, got $Actual" }

    Write-Host "[3/4] Extracting plugin bundle to $Dest..."
    $ExtractDir = Join-Path $TmpDir "extract"
    Expand-Archive -Force -Path $ZipPath -DestinationPath $ExtractDir
    New-Item -ItemType Directory -Force -Path $Dest | Out-Null
    Prepare-WindowsBinarySwap $Dest
    Copy-Item -Recurse -Force (Join-Path $ExtractDir "model-watchdog\*") $Dest
    Unblock-File -Path (Join-Path $Dest "bin\watchdog.exe") -ErrorAction SilentlyContinue
  } finally {
    Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
  }
}

Write-Host "[4/4] Running live self-check..."
& (Join-Path $Dest "bin\watchdog.exe") status
Write-Host ""
Write-Host "Installed Model Watchdog to $Dest"
