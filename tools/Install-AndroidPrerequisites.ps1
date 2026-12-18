# Deliberately opt-in. No admin, auto-acceptance, environment persistence, Studio upgrade or project creation.
[CmdletBinding(SupportsShouldProcess=$true)]
param([switch]$RestoreCli, [switch]$InstallCMake, [switch]$InstallNdk)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\Use-Android.ps1"
$cliDir = Join-Path $env:LOCALAPPDATA 'Nigamax\tools\android-cli-1.1.17205650'
$cli = Join-Path $cliDir 'android.exe'
$sha256 = 'e269c90f03f14750050ee2d9f9d84e7caf1b3f86aea1b9f009c8099ea73d5d17'
if (!$RestoreCli -and !$InstallCMake -and !$InstallNdk) {
    Write-Host 'No change. Options: -RestoreCli, -InstallCMake, -InstallNdk (approx. 781 MB download).'
    return
}
if ($RestoreCli -and !(Test-Path -LiteralPath $cli) -and $PSCmdlet.ShouldProcess($cli, 'Restore portable Android CLI')) {
    if (!(Test-Path -LiteralPath $cliDir)) { New-Item -ItemType Directory -Path $cliDir | Out-Null }
    $pending = Join-Path $cliDir ("download-" + [guid]::NewGuid().ToString() + ".tmp")
    try {
        Invoke-WebRequest -UseBasicParsing -Uri 'https://dl.google.com/android/cli/1.1.17205650/windows_x86_64/android.exe' -OutFile $pending -TimeoutSec 120
        if ((Get-FileHash -LiteralPath $pending -Algorithm SHA256).Hash -ne $sha256) { throw 'Download checksum mismatch.' }
        Rename-Item -LiteralPath $pending -NewName 'android.exe'
    } finally {
        if (Test-Path -LiteralPath $pending -PathType Leaf) { Remove-Item -LiteralPath $pending }
    }
}
if (!(Test-Path -LiteralPath $cli)) {
    if ($WhatIfPreference -and $RestoreCli) { return }
    throw 'Android CLI missing. Use -RestoreCli.'
}
if ((Get-FileHash -LiteralPath $cli -Algorithm SHA256).Hash -ne $sha256) { throw 'Unexpected CLI checksum. Verify the executable.' }
$packages = @()
if ($InstallCMake) { $packages += 'cmake/3.22.1' }
if ($InstallNdk) { $packages += 'ndk/27.1.12297006' }
foreach ($package in $packages) {
    $dest = Join-Path $env:ANDROID_HOME $package
    if (Test-Path -LiteralPath "$dest\source.properties") { Write-Host "Already present: $package"; continue }
    if (Test-Path -LiteralPath $dest) { throw "Partial installation at $dest. Inspect in Android Studio." }
    if ($PSCmdlet.ShouldProcess($env:ANDROID_HOME, "Install $package")) {
        & $cli --no-metrics "--sdk=$env:ANDROID_HOME" sdk --ignore-outdated-xmls install --no-downgrade $package
        if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath "$dest\source.properties")) { throw "Installation incomplete: $package" }
    }
}
