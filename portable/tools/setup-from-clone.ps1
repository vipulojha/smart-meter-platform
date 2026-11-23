# Clone-and-run setup for Windows 11 x64, called by START-WINDOWS.bat.
# Downloads the pinned Node.js archive (SHA-256 checked against portable\config\runtime-sources.json),
# installs dependencies from the committed package-lock.json with that Node.js, builds the client, and assembles the
# same portable application the supervisor ZIP contains, in build\portable-app. It never touches application data,
# which lives in %LOCALAPPDATA%\SmartMeterPlatform. Everything it writes stays in the clone's ignored build\ folder.
# MongoDB is not downloaded here: the application's launcher installs it on first start, as for the supervisor ZIP.
#
#   START-WINDOWS.bat            set up once, then start
#   START-WINDOWS.bat rebuild    rebuild the application after the source code changed (stop it first)
param([string]$Mode = '')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Build = Join-Path $Repo 'build'
$Downloads = Join-Path $Build 'downloads'
$App = Join-Path $Build 'portable-app'
$System32 = Join-Path $env:SystemRoot 'System32'
# Node.js download, node_modules, the build and the assembled application.
$RequiredFreeBytes = 3GB

function Stop-Setup([string]$Message, [string]$Hint) {
  Write-Host ''
  Write-Host "ERROR: $Message" -ForegroundColor Red
  if ($Hint) { Write-Host "What to do: $Hint" }
  exit 1
}

function Invoke-Step([string]$Label, [scriptblock]$Command, [string]$Hint) {
  Write-Host $Label
  & $Command
  if ($LASTEXITCODE -ne 0) { Stop-Setup "$Label failed (exit code $LASTEXITCODE)." $Hint }
}

if ($Mode -and $Mode -ne 'rebuild') { Stop-Setup "Unknown option '$Mode'." 'Run START-WINDOWS.bat, or START-WINDOWS.bat rebuild.' }
$Rebuild = $Mode -eq 'rebuild'

# Supported system: the bundled runtimes are Windows x64 builds and the launcher requires Windows 11.
if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
  Stop-Setup "This computer's processor type ($env:PROCESSOR_ARCHITECTURE) is not supported." 'Use a Windows 11 computer with a 64-bit Intel or AMD (x64) processor.'
}
if ([Environment]::OSVersion.Version.Build -lt 22000) {
  Stop-Setup 'This version of Windows is not supported.' 'Use Windows 11 (build 22000 or later).'
}

$Sources = Get-Content -Raw -Path (Join-Path $Repo 'portable\config\runtime-sources.json') | ConvertFrom-Json
$NodeDir = Join-Path $Build "node-v$($Sources.node.version)-win-x64"
$AppReady = Test-Path (Join-Path $App 'START-HERE.bat')
if ($AppReady -and -not $Rebuild) {
  Write-Host "Using the application already set up in $App"
  exit 0
}

# A running copy keeps its files open; replacing it underneath would break it.
$running = Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith("$App\", [StringComparison]::OrdinalIgnoreCase) }
if ($running) { Stop-Setup 'The application is running from this folder.' 'Stop it with STOP-WINDOWS.bat, then run START-WINDOWS.bat rebuild again.' }

try { $free = (New-Object System.IO.DriveInfo ([IO.Path]::GetPathRoot($Repo))).AvailableFreeSpace } catch { $free = $null }
if ($null -ne $free -and $free -lt $RequiredFreeBytes) {
  Stop-Setup ("Not enough free disk space: {0:N1} GB free, about {1:N0} GB needed." -f ($free / 1GB), ($RequiredFreeBytes / 1GB)) 'Free some disk space on this drive, or clone the project to another drive.'
}

function Get-Runtime($Entry) {
  $file = Join-Path $Downloads $Entry.archive
  if ((Test-Path $file) -and (Get-FileHash -Algorithm SHA256 -Path $file).Hash -eq $Entry.sha256) { return $file }
  New-Item -ItemType Directory -Force -Path $Downloads | Out-Null
  $partial = "$file.partial"
  if (Test-Path $partial) { Remove-Item -Force $partial }
  Write-Host "Downloading $($Entry.url)"
  & (Join-Path $System32 'curl.exe') --fail --location --retry 3 --progress-bar --output $partial $Entry.url
  if ($LASTEXITCODE -ne 0) {
    if (Test-Path $partial) { Remove-Item -Force $partial }
    Stop-Setup "Could not download $($Entry.archive) (curl exit code $LASTEXITCODE)." "Check the internet connection and run START-WINDOWS.bat again. Offline: copy $($Entry.archive) from $($Entry.url) into $Downloads yourself."
  }
  $actual = (Get-FileHash -Algorithm SHA256 -Path $partial).Hash
  if ($actual -ne $Entry.sha256) {
    Remove-Item -Force $partial
    Stop-Setup "The downloaded $($Entry.archive) does not match the approved checksum (got $actual)." 'Run START-WINDOWS.bat again. If it keeps failing, the download source or a proxy is altering the file: do not use it.'
  }
  Move-Item -Force -Path $partial -Destination $file
  return $file
}

$NodeZip = Get-Runtime $Sources.node

# Node.js used only to build: unpacked to a temporary folder and renamed when complete, so an interrupted unpack is redone.
if (-not (Test-Path (Join-Path $NodeDir 'node.exe'))) {
  $unpack = "$NodeDir.partial"
  if (Test-Path $unpack) { Remove-Item -Recurse -Force $unpack }
  New-Item -ItemType Directory -Path $unpack | Out-Null
  # tar.exe reads its arguments in the ANSI code page, so it is run inside the folder with a relative (ASCII) archive path.
  Push-Location $unpack
  try {
    $relativeZip = Resolve-Path -Relative -LiteralPath $NodeZip
    Invoke-Step 'Unpacking Node.js' { & (Join-Path $System32 'tar.exe') -xf $relativeZip } 'Run START-WINDOWS.bat again.'
  } finally { Pop-Location }
  Move-Item -Path (Join-Path $unpack (Split-Path -Leaf $NodeDir)) -Destination $NodeDir
  Remove-Item -Recurse -Force $unpack
}

# Only the pinned Node.js and Windows itself are on PATH, so no globally installed Node.js, npm or Python is used.
$env:Path = "$NodeDir;$System32;$env:SystemRoot;$System32\WindowsPowerShell\v1.0"
$env:MONGOMS_DISABLE_POSTINSTALL = '1' # the test-only database helper must not download its own MongoDB
$env:npm_config_audit = 'false'
$env:npm_config_fund = 'false'
$env:npm_config_update_notifier = 'false'
$Npm = Join-Path $NodeDir 'npm.cmd'

Push-Location $Repo
try {
  $lockHash = (Get-FileHash -Algorithm SHA256 -Path (Join-Path $Repo 'package-lock.json')).Hash
  $stamp = Join-Path $Build 'npm-ci.sha256'
  if (-not (Test-Path (Join-Path $Repo 'node_modules')) -or -not (Test-Path $stamp) -or (Get-Content -Raw $stamp).Trim() -ne $lockHash) {
    if (Test-Path $stamp) { Remove-Item -Force $stamp }
    Invoke-Step 'Installing dependencies from package-lock.json (npm ci)' { & $Npm ci } 'Check the internet connection (npm needs https://registry.npmjs.org) and run START-WINDOWS.bat again.'
    Set-Content -Path $stamp -Value $lockHash -Encoding ascii
  }
  Invoke-Step 'Building the web interface' { & $Npm run build } 'Run START-WINDOWS.bat rebuild. If it fails again, report the message above.'

  $next = "$App.new"
  if (Test-Path $next) { Remove-Item -Recurse -Force $next }
  Invoke-Step 'Assembling the application' { & (Join-Path $NodeDir 'node.exe') (Join-Path $Repo 'portable\tools\stage-portable.mjs') --out $next --node-zip $NodeZip } 'Run START-WINDOWS.bat rebuild.'
  if (Test-Path $App) { Remove-Item -Recurse -Force $App }
  Move-Item -Path $next -Destination $App
} finally {
  Pop-Location
}
Write-Host "Set up in $App"
exit 0
