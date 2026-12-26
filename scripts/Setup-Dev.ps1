#Requires -Version 7.2
<#
.SYNOPSIS
  Prepares this repository for development on Windows: tools, dependencies and the test browser.

.DESCRIPTION
  Safe to run again at any time. It reads what the repository needs from its own files, then:
    1. Checks Node.js against the version package.json asks for, and installs or updates it with winget if needed.
    2. Installs pnpm at the version package.json names, if the repository uses pnpm.
    3. Checks for Rust and the Visual C++ build tools, if the repository has a Tauri desktop app (src-tauri).
    4. Installs the packages from the lock file.
    5. Downloads the Chromium that the browser tests use.

  This file is identical in the owner's repositories; change every copy together (Get-FileHash).

.PARAMETER SkipTools
  Optional. Never install Node.js, pnpm, Rust or the build tools; stop with a message if a required one is missing.
.PARAMETER SkipDesktop
  Optional. Leave out what only the desktop app needs: Rust and the Visual C++ build tools (several GB).
.PARAMETER SkipBrowser
  Optional. Do not download Chromium. The browser tests then need the CHROMIUM_PATH environment variable.
.PARAMETER Check
  Optional. Afterward, run the type check and the unit tests to prove that the setup works.
.PARAMETER Start
  Optional. Afterward, start the development server. Stop it with Ctrl+C.

.EXAMPLE
  .\scripts\Setup-Dev.ps1 -WhatIf

  Lists what would be installed, and changes nothing.
.EXAMPLE
  .\scripts\Setup-Dev.ps1 -Check -Start
.EXAMPLE
  .\scripts\Setup-Dev.ps1 -SkipTools -SkipDesktop -SkipBrowser -Check -Start
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [switch]$SkipTools,
    [switch]$SkipDesktop,
    [switch]$SkipBrowser,
    [switch]$Check,
    [switch]$Start
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0
# Exit codes are checked in Invoke-Native, which names the command that failed.
$PSNativeCommandUseErrorActionPreference = $false

$root = Split-Path -Parent $PSScriptRoot
$package = Get-Content -Raw (Join-Path $root 'package.json') | ConvertFrom-Json -AsHashtable

function Write-Step([string]$Text) { Write-Host "`n== $Text" -ForegroundColor Cyan }

function Test-Tool([string]$Name) { [bool](Get-Command $Name -CommandType Application, ExternalScript -ErrorAction Ignore) }

function Invoke-Native([string]$Command, [string[]]$Arguments, [string]$WorkingFolder = $root) {
    $line = "$Command $($Arguments -join ' ')"
    if (-not $PSCmdlet.ShouldProcess($WorkingFolder, $line)) { return }
    Push-Location $WorkingFolder
    try {
        & $Command @Arguments
        if ($LASTEXITCODE -ne 0) { throw "'$line' failed with exit code $LASTEXITCODE." }
    }
    finally { Pop-Location }
}

# An installer changes PATH for new windows only; this window reads it again.
function Update-Path {
    if (-not $IsWindows) { return }
    $known = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $all = @($env:Path, [Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User')) -join ';'
    $env:Path = ($all -split ';' | Where-Object { $_ -and $known.Add($_) }) -join ';'
}

function Install-Tool([string]$Id, [string]$Name, [string[]]$More = @()) {
    if ($SkipTools) { throw "$Name is missing or too old, and -SkipTools was given. Install it (winget id $Id), then run this script again." }
    if (-not (Test-Tool 'winget')) { throw "$Name is missing or too old, and winget is not available. Install $Name by hand, then run this script again." }
    Invoke-Native 'winget' (@('install', '--id', $Id, '--exact', '--source', 'winget', '--accept-package-agreements', '--accept-source-agreements') + $More)
    Update-Path
}

function Get-NodeVersion {
    if (-not (Test-Tool 'node')) { return $null }
    [version]((& node --version) -replace '^v', '' -replace '-.*$', '')
}

Write-Step 'Node.js'
$wanted = [version]'22.0'
if ($package.ContainsKey('engines') -and $package.engines.ContainsKey('node') -and $package.engines.node -match '(\d+)(?:\.(\d+))?') {
    $wanted = [version]::new([int]$Matches[1], $Matches.ContainsKey(2) ? [int]$Matches[2] : 0)
}
$node = Get-NodeVersion
if ($null -eq $node -or $node -lt $wanted) {
    Install-Tool 'OpenJS.NodeJS.LTS' "Node.js $wanted or later"
    $node = Get-NodeVersion
    if (-not $WhatIfPreference -and ($null -eq $node -or $node -lt $wanted)) {
        throw "Node.js $wanted or later is still not on PATH (found: $($node ?? 'none')). Open a new PowerShell window and run this script again."
    }
}
Write-Host "Node.js $($node ?? '(not installed)'); this repository needs $wanted or later."

$usesPnpm = Test-Path (Join-Path $root 'pnpm-lock.yaml')
$manager = $usesPnpm ? 'pnpm' : 'npm'
if ($usesPnpm) {
    Write-Step 'pnpm'
    if (-not (Test-Tool 'pnpm')) {
        if ($SkipTools) { throw 'pnpm is missing, and -SkipTools was given. Install it with: npm install --global pnpm' }
        # Through npm rather than corepack, which needs an elevated window and is not part of newer Node.js versions.
        $spec = ($package.ContainsKey('packageManager') -and $package.packageManager -match '^pnpm@[\d.]+') ? $Matches[0] : 'pnpm'
        Invoke-Native 'npm' @('install', '--global', $spec)
        Update-Path
    }
    if (Test-Tool 'pnpm') {
        # Asked from the repository's folder, where pnpm and corepack answer with the version package.json names.
        Push-Location $root
        try { Write-Host "pnpm $(& pnpm --version)" } finally { Pop-Location }
    }
}

if ((Test-Path (Join-Path $root 'src-tauri')) -and -not $SkipDesktop) {
    Write-Step 'Desktop app: Rust and the Visual C++ build tools'
    if (Test-Tool 'cargo') { Write-Host (& cargo --version) }
    else { Install-Tool 'Rustlang.Rustup' 'Rust' }
    if ($IsWindows) {
        $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
        $tools = (Test-Path $vswhere) ? (& $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath) : $null
        if ($tools) { Write-Host "Visual C++ build tools: $tools" }
        else {
            Install-Tool 'Microsoft.VisualStudio.2022.BuildTools' 'The Visual C++ build tools' @(
                '--override', '--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended')
        }
    }
}

Write-Step "Packages ($manager)"
# Both install exactly what the lock file says, as CI does.
Invoke-Native $manager ($usesPnpm ? @('install', '--frozen-lockfile') : @('ci'))

if (-not $SkipBrowser) {
    Write-Step 'Chromium for the browser tests'
    # In a workspace, Playwright is a dependency of the web app rather than of the root.
    $folder = $root, (Join-Path $root 'apps' 'web') | Where-Object { Test-Path (Join-Path $_ 'playwright.config.ts') } | Select-Object -First 1
    if ($usesPnpm) { Invoke-Native 'pnpm' @('exec', 'playwright', 'install', 'chromium') }
    else { Invoke-Native 'npx' @('playwright', 'install', 'chromium') ($folder ?? $root) }
}

if ($Check) {
    Write-Step 'Type check and unit tests'
    Invoke-Native $manager @('run', 'typecheck')
    Invoke-Native $manager @('test')
}

$dev = 'dev', 'dev:web' | Where-Object { $package.scripts.ContainsKey($_) } | Select-Object -First 1
Write-Host "`nReady: $root" -ForegroundColor Green
Write-Host "Development server: $manager run $dev"
if (Test-Path (Join-Path $PSScriptRoot 'Build-Installer.ps1')) { Write-Host 'Windows installer:  .\scripts\Build-Installer.ps1' }
if (Test-Path (Join-Path $PSScriptRoot 'Install-App.ps1')) { Write-Host 'Start menu app:     .\scripts\Install-App.ps1' }

if ($Start) {
    Write-Step "$manager run $dev (Ctrl+C stops it)"
    Invoke-Native $manager @('run', $dev)
}
