param(
  [ValidateSet("install", "update", "uninstall")]
  [string]$Action = "install",
  [string]$Repo = $env:DISCORD_RPC_REPO
)

$ErrorActionPreference = "Stop"

$DefaultRepo = "https://github.com/Zakkkk223/antigravity-discord-rpc.git"
if (-not $Repo) { $Repo = $DefaultRepo }

$PluginsRoot = Join-Path $env:USERPROFILE ".gemini\config\plugins"
$TargetDir = Join-Path $PluginsRoot "discord-rpc"
$DataDir = Join-Path $env:USERPROFILE ".gemini\antigravity\plugin_data\discord-rpc"

function Test-LocalSource {
  if (-not $PSScriptRoot) { return $false }
  return (Test-Path (Join-Path $PSScriptRoot "plugin.json")) -and
         (Test-Path (Join-Path $PSScriptRoot "scripts\daemon.mjs"))
}

function Copy-RuntimeBundle([string]$SourceDir, [string]$DestDir) {
  $RuntimeItems = @(
    "plugin.json",
    "mcp_config.json",
    "hooks.json",
    "README.md",
    "LICENSE",
    "assets",
    "scripts",
    "shared",
    "sidecars",
    "test"
  )
  New-Item -ItemType Directory -Path $DestDir -Force | Out-Null
  foreach ($item in $RuntimeItems) {
    $src = Join-Path $SourceDir $item
    if (Test-Path $src) {
      Copy-Item -Path $src -Destination (Join-Path $DestDir $item) -Recurse -Force
    }
  }
}

if ($Action -eq "uninstall") {
  if (Get-Command agy -ErrorAction SilentlyContinue) {
    try { agy plugin disable discord-rpc | Out-Null } catch {}
  }
  if (Test-Path $TargetDir) {
    Remove-Item -Path $TargetDir -Recurse -Force
    Write-Host "Removed plugin directory: $TargetDir" -ForegroundColor Green
  } else {
    Write-Host "Plugin directory not found: $TargetDir" -ForegroundColor Yellow
  }
  Write-Host "Note: Local settings remain in $DataDir (delete manually if you want a full wipe)."
  exit 0
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "Node.js (>= 20) is required. Install Node.js first and re-run."
}

New-Item -ItemType Directory -Path $PluginsRoot -Force | Out-Null

if (Test-LocalSource) {
  $srcFull = (Resolve-Path $PSScriptRoot).Path
  $dstFull = if (Test-Path $TargetDir) { (Resolve-Path $TargetDir).Path } else { $TargetDir }
  if ($srcFull -ieq $dstFull) {
    Write-Host "Plugin is already in target directory: $TargetDir" -ForegroundColor Cyan
  } else {
    Copy-RuntimeBundle $srcFull $TargetDir
    Write-Host "Installed discord-rpc from local source to $TargetDir" -ForegroundColor Green
  }
} else {
  if ($Repo -match "<your-username>|<your-repo>") {
    throw "Repository URL placeholder is not configured. Pass -Repo https://github.com/<owner>/<repo>.git or run install.ps1 from a local clone."
  }
  $gitCmd = Get-Command git -ErrorAction SilentlyContinue
  if ($gitCmd) {
    if ((Test-Path (Join-Path $TargetDir ".git")) -and $Action -eq "update") {
      git -C $TargetDir pull --ff-only
      Write-Host "Updated discord-rpc via git pull." -ForegroundColor Green
    } else {
      if (Test-Path $TargetDir) { Remove-Item -Path $TargetDir -Recurse -Force }
      git clone --depth 1 --single-branch $Repo $TargetDir
      Write-Host "Cloned discord-rpc into $TargetDir" -ForegroundColor Green
    }
  } else {
    $zipUrl = ($Repo -replace "\.git$", "") + "/releases/latest/download/discord-rpc.zip"
    $tmpZip = Join-Path $env:TEMP ("discord-rpc-" + [Guid]::NewGuid().ToString("N") + ".zip")
    try {
      Write-Host "Git not found; downloading release archive from $zipUrl ..." -ForegroundColor Cyan
      Invoke-WebRequest -Uri $zipUrl -OutFile $tmpZip -UseBasicParsing
      if (Test-Path $TargetDir) { Remove-Item -Path $TargetDir -Recurse -Force }
      Expand-Archive -Path $tmpZip -DestinationPath $PluginsRoot -Force
      Write-Host "Extracted discord-rpc into $TargetDir" -ForegroundColor Green
    } finally {
      if (Test-Path $tmpZip) { Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue }
    }
  }
}

$agyCmd = Get-Command agy -ErrorAction SilentlyContinue
if ($agyCmd) {
  try {
    agy plugin validate --strict $TargetDir
    agy plugin enable discord-rpc
  } catch {
    Write-Host "Note: Could not auto-enable via agy CLI; enable 'discord-rpc' in Antigravity Customizations UI." -ForegroundColor Yellow
  }
}

Write-Host ""
Write-Host "Installation complete!" -ForegroundColor Green
Write-Host "  1. Open Discord Desktop (with Activity Privacy enabled)."
Write-Host "  2. Restart Antigravity once (or toggle 'discord-rpc' in Customizations -> Installed)."
Write-Host "  3. Open the 'Discord RPC' panel in the right sidebar to customize logo & privacy toggles."
