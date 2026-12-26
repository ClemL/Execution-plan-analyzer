#Requires -Version 7.2
<#
.SYNOPSIS
  Adds the web app to the Windows Start menu, opening in its own window without the address bar.

.DESCRIPTION
  Creates a shortcut that starts Edge or Chrome in app mode on the app's address, with the app's icon. Nothing else is
  installed, no administrator rights are needed, and -Uninstall removes everything it created.

  The browser's own install (the gear, then Install as an app) does the same from inside the app and also lists it
  under Windows Settings, Apps. Use this script where that is not offered, for a local development server, or to set up
  several computers.

.PARAMETER Url
  Optional. The address to open. Example: http://localhost:5173
.PARAMETER Name
  Optional. The shortcut's name. Example: Execution Plan Analyzer (local)
.PARAMETER Browser
  Optional. Edge (the default) or Chrome.
.PARAMETER Desktop
  Optional. Also put a shortcut on the desktop.
.PARAMETER Uninstall
  Optional. Remove the shortcuts and the icon of the app with this name.

.EXAMPLE
  .\scripts\Install-App.ps1
.EXAMPLE
  .\scripts\Install-App.ps1 -Url "http://localhost:5173" -Name "Execution Plan Analyzer (local)" -Browser Chrome -Desktop
.EXAMPLE
  .\scripts\Install-App.ps1 -Name "Execution Plan Analyzer (local)" -Uninstall
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [ValidatePattern('^https?://[^\s"]+$')][string]$Url = 'https://clems-execution-plan-analyzer-six.vercel.app/',
    [ValidatePattern('^[^\\/:*?"<>|]+$')][string]$Name = 'Execution Plan Analyzer',
    [ValidateSet('Edge', 'Chrome')][string]$Browser = 'Edge',
    [switch]$Desktop,
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0
if (-not $IsWindows) { throw 'This script creates Windows shortcuts, so it only runs on Windows.' }

$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) "$Name.lnk"
$desktopLink = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) "$Name.lnk"
$icon = Join-Path $env:LOCALAPPDATA 'WebAppIcons' "$Name.ico"

if ($Uninstall) {
    $found = $startMenu, $desktopLink, $icon | Where-Object { Test-Path -LiteralPath $_ }
    if (-not $found) { Write-Host "Nothing named '$Name' was installed by this script."; return }
    foreach ($path in $found) {
        if ($PSCmdlet.ShouldProcess($path, 'Remove')) { Remove-Item -LiteralPath $path; Write-Host "Removed $path" }
    }
    return
}

$exe = $Browser -eq 'Edge' ? 'msedge.exe' : 'chrome.exe'
# The browser's installer registers its path here, for this user or for the computer.
$program = 'HKCU:', 'HKLM:' |
    ForEach-Object { (Get-ItemProperty -Path "$_\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exe" -ErrorAction Ignore)?.'(default)' } |
    Where-Object { $_ -and (Test-Path -LiteralPath $_.Trim('"')) } |
    Select-Object -First 1
if (-not $program) { throw "$Browser was not found on this computer. Try -Browser $($Browser -eq 'Edge' ? 'Chrome' : 'Edge')." }
$program = $program.Trim('"')

# A shortcut takes an .ico. Since Windows Vista one may hold a PNG as it is, behind a 22-byte header.
function ConvertTo-Icon([string]$Png, [string]$Ico, [byte]$Size) {
    $image = [IO.File]::ReadAllBytes($Png)
    $header = [byte[]](0, 0, 1, 0, 1, 0, $Size, $Size, 0, 0, 1, 0, 32, 0) + [BitConverter]::GetBytes([uint32]$image.Length) + [BitConverter]::GetBytes([uint32]22)
    [IO.File]::WriteAllBytes($Ico, [byte[]]($header + $image))
}

$root = Split-Path -Parent $PSScriptRoot
$png = (Join-Path $root 'public' 'icon-192.png'), (Join-Path $root 'apps' 'web' 'public' 'icon-192.png') |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if ($png -and $PSCmdlet.ShouldProcess($icon, 'Write the icon')) {
    $null = New-Item -ItemType Directory -Path (Split-Path -Parent $icon) -Force
    ConvertTo-Icon -Png $png -Ico $icon -Size 192
}

$shell = New-Object -ComObject WScript.Shell
foreach ($path in @($startMenu) + ($Desktop ? @($desktopLink) : @())) {
    if (-not $PSCmdlet.ShouldProcess($path, "Create a shortcut to $Url")) { continue }
    $link = $shell.CreateShortcut($path)
    $link.TargetPath = $program
    $link.Arguments = "--app=$Url"
    $link.Description = "$Name ($Url)"
    if (Test-Path -LiteralPath $icon) { $link.IconLocation = "$icon,0" }
    $link.Save()
    Write-Host "Created $path"
}
