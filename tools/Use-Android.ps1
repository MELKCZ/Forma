# Dot-source this file. Only this process and its children inherit the environment.
[CmdletBinding()]
param([string]$Sdk = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }))

& {
    param($requestedSdk)
    $ErrorActionPreference = 'Stop'
    $root = (Resolve-Path -LiteralPath $requestedSdk).Path.TrimEnd('\')
    $platformTools = Join-Path $root 'platform-tools'
    if (!(Test-Path -LiteralPath "$platformTools\adb.exe" -PathType Leaf)) { throw "ADB not found under $root." }
    if ($env:ANDROID_SDK_ROOT -and ($env:ANDROID_SDK_ROOT.TrimEnd('\') -ne $root)) {
        throw 'ANDROID_HOME and ANDROID_SDK_ROOT differ. Check the current shell before continuing.'
    }
    $cliDir = Join-Path $env:LOCALAPPDATA 'Nigamax\tools\android-cli-1.1.17205650'
    $prefix = @($platformTools)
    if (Test-Path -LiteralPath "$cliDir\android.exe" -PathType Leaf) { $prefix += $cliDir }
    $env:ANDROID_HOME = $root
    $env:Path = ($prefix + @($env:Path -split ';' | Where-Object { $_ -and ($prefix -notcontains $_.TrimEnd('\')) })) -join ';'
    Write-Host "ANDROID_HOME = $root (process)"
} $Sdk
