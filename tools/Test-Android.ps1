# Read-only preflight. ADB may start its local daemon. Device identifiers are suppressed.
[CmdletBinding()]
param([switch]$RequireBuild, [switch]$RequirePhone)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\Use-Android.ps1"
$missing = @()
foreach ($item in @('git.exe','node.exe','npm.cmd','java.exe','javac.exe','adb.exe')) {
    if (!(Get-Command $item -ErrorAction SilentlyContinue)) { $missing += $item }
}
foreach ($file in @('platforms\android-36\android.jar','build-tools\36.0.0\aapt2.exe',
    'cmake\3.22.1\bin\cmake.exe','ndk\27.1.12297006\source.properties',
    'ndk\27.1.12297006\toolchains\llvm\prebuilt\windows-x86_64\bin\clang.exe')) {
    if (!(Test-Path -LiteralPath (Join-Path $env:ANDROID_HOME $file) -PathType Leaf)) { $missing += $file }
}
if (!$env:JAVA_HOME -or !(Test-Path -LiteralPath "$env:JAVA_HOME\bin\javac.exe")) {
    $missing += 'JAVA_HOME (JDK)'
} else {
    $jv = & "$env:JAVA_HOME\bin\javac.exe" -version
    Write-Host "JAVA_HOME -> $jv"
    if ($jv -notmatch 'javac 21\.') { Write-Warning 'JDK differs from the reviewed JDK 21.' }
}
if (Get-Command node.exe -ErrorAction SilentlyContinue) {
    $node = [version](& node.exe -p 'process.versions.node')
    Write-Host "Node $node"
    if ($node.Major -ne 24 -or $node -lt [version]'24.3.0') { Write-Warning 'Expected Node 24.x >= 24.3.0 for the reviewed environment.' }
}
& adb.exe version
$devices = @(& adb.exe devices)
if ($LASTEXITCODE -ne 0) { throw 'ADB failed.' }
$online = @($devices | Where-Object { $_ -match '^\S+\s+device\s*$' -and $_ -notmatch '^emulator-' })
$blocked = @($devices | Where-Object { $_ -match '\s+(offline|unauthorized)\s*$' })
Write-Host "Physical or network devices online: $($online.Count). Offline or unauthorized: $($blocked.Count)."
if ($missing.Count) { Write-Warning ("Missing build prerequisites: " + ($missing -join ', ')) }
else { Write-Host 'Reviewed build prerequisites found. A compilation is still required.' }
if ($RequireBuild -and $missing.Count) { throw 'Build prerequisites incomplete.' }
if ($RequirePhone -and $online.Count -ne 1) { throw 'Connect and authorize one phone, then check adb devices -l.' }
