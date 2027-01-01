# Windows launcher for Model Watchdog (supports prebuilt bin\watchdog.exe and automatic PLUGIN_DATA bootstrap).
$ErrorActionPreference = "Stop"
$Repo = "threadshare/antigravity-model-watchdog"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = if ($env:PLUGIN_ROOT) { $env:PLUGIN_ROOT } else { Split-Path -Parent $ScriptDir }
$Version = "1.4.0"
$PluginJsonPath = Join-Path $RootDir "plugin.json"
if (Test-Path $PluginJsonPath) {
  try {
    $ParsedVer = (Get-Content $PluginJsonPath -Raw | ConvertFrom-Json).version
    if ($ParsedVer) { $Version = $ParsedVer }
  } catch {}
}
$BundledExe = Join-Path $RootDir "bin\watchdog.exe"

if (Test-Path $BundledExe) {
  & $BundledExe @args
  exit $LASTEXITCODE
}

$DataDir = if ($env:PLUGIN_DATA) {
  $env:PLUGIN_DATA
} else {
  Join-Path $HOME ".gemini\antigravity\plugin_data\model-watchdog"
}
foreach ($a in $args) {
  if ($a -like "--data-dir=*") { $DataDir = $a.Substring(11) }
  elseif ($a -like "--data_dir=*") { $DataDir = $a.Substring(11) }
}

$ArchRaw = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
$Arch = switch -Regex ($ArchRaw) {
  "ARM64" { "arm64" }
  default { "amd64" }
}
$CacheBin = Join-Path $DataDir "bin\watchdog-$Version-windows-$Arch.exe"
if (Test-Path $CacheBin) {
  & $CacheBin @args
  exit $LASTEXITCODE
}

if ($args.Count -eq 0 -or $args[0] -eq "hook" -or $args[0] -eq "--hook") {
  [Console]::Out.WriteLine("{}")
  exit 0
}

$BinDir = Join-Path $DataDir "bin"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
$Archive = "antigravity-model-watchdog-windows-$Arch.zip"
$BaseUrl = "https://github.com/$Repo/releases/download/v$Version"
$TmpDir = Join-Path $BinDir (".stage-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null
try {
  $ZipPath = Join-Path $TmpDir $Archive
  $SumsPath = Join-Path $TmpDir "SHA256SUMS"
  Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/$Archive" -OutFile $ZipPath
  Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/SHA256SUMS" -OutFile $SumsPath
  $Expected = ""
  foreach ($line in (Get-Content $SumsPath)) {
    $parts = $line -split "\s+", 2
    if ($parts.Length -eq 2 -and ($parts[1].TrimStart('*') -eq $Archive)) {
      $Expected = $parts[0].ToLowerInvariant()
      break
    }
  }
  $Actual = (Get-FileHash -Algorithm SHA256 -Path $ZipPath).Hash.ToLowerInvariant()
  if ($Expected -and ($Actual -eq $Expected)) {
    $ExtractDir = Join-Path $TmpDir "extract"
    Expand-Archive -Force -Path $ZipPath -DestinationPath $ExtractDir
    $ExtractedExe = Join-Path $ExtractDir "model-watchdog\bin\watchdog.exe"
    Unblock-File -Path $ExtractedExe -ErrorAction SilentlyContinue
    Move-Item -Force $ExtractedExe $CacheBin
  }
} finally {
  Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
}

if (Test-Path $CacheBin) {
  & $CacheBin @args
  exit $LASTEXITCODE
}

Write-Error "Model Watchdog: watchdog.exe not found and bootstrap failed."
exit 1
