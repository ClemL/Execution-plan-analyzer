<#
.SYNOPSIS
  Sets up a Windows 10/11 PC to run and develop Execution Plan Analyzer.

.DESCRIPTION
  Checks for Git and Node.js 22+, installing any that are missing with winget.
  PATH is reloaded first and after each install, so newly installed tools are found in the same session.
  Unless -CheckOnly or -InstallOnly is given, it then installs the repository's npm packages.
  Safe to run again: tools already installed are left alone. Installers may show a UAC prompt.
  Exits with code 1 if a tool is still missing or a step fails.

  Execution Plan Analyzer is a web app with no desktop version, so there is no Windows installer to build.

.PARAMETER CheckOnly
  Report which tools are present or missing. Installs and builds nothing.

.PARAMETER InstallOnly
  Install missing tools, but no npm packages.

.PARAMETER Browser
  Also download the Chromium build the Playwright browser tests use.

.PARAMETER Check
  After setup, run the checks CI runs, except the browser tests: npm run typecheck, npm test, npm run build, npm run corpus -- report.

.PARAMETER Run
  After setup, start the development server (http://localhost:5173).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -CheckOnly

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -Browser -Check

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\setup-windows.ps1 -Run
#>
[CmdletBinding()]
param(
  [switch]$CheckOnly,
  [switch]$InstallOnly,
  [switch]$Browser,
  [switch]$Check,
  [switch]$Run
)

$ErrorActionPreference = "Stop"

if ($env:OS -ne "Windows_NT") {
  throw "This script supports Windows only."
}

$Root = Split-Path -Parent $PSScriptRoot

# A terminal keeps the PATH it started with. Merge in the saved values and keep session-only entries.
function Update-SessionPath {
  $separator = [IO.Path]::PathSeparator
  $saved = @(
    [Environment]::GetEnvironmentVariable("Path", "Machine")
    [Environment]::GetEnvironmentVariable("Path", "User")
    $env:PATH
  ) | Where-Object { $_ }
  $entries = ($saved -join $separator) -split [regex]::Escape($separator) | Where-Object { $_ } | Select-Object -Unique
  $env:PATH = $entries -join $separator
}

function Test-Command([string]$Name) {
  return [bool](Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue)
}

# npm.cmd rather than npm: Windows PowerShell would pick npm.ps1, which an execution policy can block.
function Invoke-Step([string]$Label, [string]$File, [string[]]$Arguments) {
  Write-Host ""
  Write-Host "==> $Label" -ForegroundColor Cyan
  & $File @Arguments | Out-Host
  if ($LASTEXITCODE -ne 0) {
    throw "$Label failed (exit code $LASTEXITCODE)."
  }
}

# Each check returns the version or location found, or nothing when the requirement is not met.
function Get-GitVersion {
  if (-not (Test-Command "git")) { return }
  & git --version
}

function Get-NodeVersion {
  if (-not (Test-Command "node") -or -not (Test-Command "npm.cmd")) { return }
  $version = & node --version
  if ($version -match '^v(\d+)\.' -and [int]$Matches[1] -ge 22) { return $version }
}

$tools = @(
  @{
    Name = "Git"; Id = "Git.Git"; Check = ${function:Get-GitVersion}; Extra = @()
    Hint = "Install Git for Windows and reopen PowerShell."
  }
  @{
    Name = "Node.js 22+"; Id = "OpenJS.NodeJS.LTS"; Check = ${function:Get-NodeVersion}; Extra = @()
    Hint = "If a version manager controls Node.js, select version 22 or later there."
  }
)

Update-SessionPath

Write-Host "==> Checking prerequisites" -ForegroundColor Cyan
$missing = @()
foreach ($tool in $tools) {
  $found = & $tool.Check
  if ($found) {
    Write-Host "[ok]      $($tool.Name): $found" -ForegroundColor Green
    continue
  }
  if ($CheckOnly) {
    Write-Host "[missing] $($tool.Name)" -ForegroundColor Yellow
    $missing += $tool
    continue
  }
  if (-not (Test-Command "winget")) {
    throw "winget was not found. Install 'App Installer' from the Microsoft Store, then run this script again."
  }

  Write-Host "[install] $($tool.Name) ($($tool.Id))..." -ForegroundColor Yellow
  $extra = $tool.Extra
  & winget install --id $tool.Id --exact --source winget --accept-package-agreements --accept-source-agreements @extra | Out-Host
  $wingetExitCode = $LASTEXITCODE

  # winget also returns non-zero for "already installed" and "restart needed", so the check decides.
  Update-SessionPath
  $found = & $tool.Check
  if ($found) {
    Write-Host "[ok]      $($tool.Name): $found" -ForegroundColor Green
  }
  else {
    Write-Host "[missing] $($tool.Name) (winget exit code $wingetExitCode). $($tool.Hint)" -ForegroundColor Red
    $missing += $tool
  }
}

Write-Host ""
if ($missing.Count -gt 0) {
  Write-Host "Still missing: $(($missing | ForEach-Object { $_.Name }) -join ', ')" -ForegroundColor Red
  if (-not $CheckOnly) {
    Write-Host "If a tool was just installed, close and reopen PowerShell, then run this script again."
  }
  exit 1
}
if ($CheckOnly -or $InstallOnly) {
  Write-Host "All tools are ready. Run this script without -CheckOnly or -InstallOnly to install the npm packages." -ForegroundColor Green
  exit 0
}

Push-Location $Root
try {
  Invoke-Step "Installing npm packages" "npm.cmd" @("ci", "--include=dev")
  if ($Browser) {
    Invoke-Step "Downloading Chromium for the browser tests" "npx.cmd" @("playwright", "install", "chromium")
  }
  if ($Check) {
    Invoke-Step "npm run typecheck" "npm.cmd" @("run", "typecheck")
    Invoke-Step "npm test" "npm.cmd" @("test")
    Invoke-Step "npm run build" "npm.cmd" @("run", "build")
    Invoke-Step "npm run corpus -- report" "npm.cmd" @("run", "corpus", "--", "report")
  }
  if ($Run) {
    Invoke-Step "Starting Execution Plan Analyzer at http://localhost:5173 (Ctrl+C stops it)" "npm.cmd" @("run", "dev")
  }

  Write-Host ""
  Write-Host "Setup is complete. From the repository root:" -ForegroundColor Green
  Write-Host "  Start the app:       npm run dev"
  Write-Host "  Run the unit tests:  npm test"
}
finally {
  Pop-Location
}
exit 0
