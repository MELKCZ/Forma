$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\Use-Android.ps1"
$root = Split-Path $PSScriptRoot
$apk = Join-Path $root 'apps\mobile\android\app\build\outputs\apk\release\app-release.apk'
if (!(Test-Path $apk)) { throw 'APK not built yet' }

$dest = Join-Path $root 'Forma.apk'
Copy-Item -LiteralPath $apk -Destination $dest -Force

$rawDevices = & adb.exe devices
$serials = @()
foreach ($line in $rawDevices) {
  if ($line -match '^(\S+)\s+device$') {
    $serials += $Matches[1]
  }
}

if ($serials.Count -eq 0) {
  Write-Host "No authorized Android devices connected via ADB." -ForegroundColor Yellow
  Write-Host "APK is ready at: $dest" -ForegroundColor Cyan
  Write-Host "Connect Samsung Galaxy S22+ and/or Xiaomi Redmi Note 12 with USB debugging enabled, then re-run this script."
  exit 0
}

foreach ($serial in $serials) {
  $model = (& adb.exe -s $serial shell getprop ro.product.model).Trim()
  $brand = (& adb.exe -s $serial shell getprop ro.product.brand).Trim()
  Write-Host "Installing Forma on $brand $model ($serial)..." -ForegroundColor Cyan
  & adb.exe -s $serial install -r "$dest"
  if ($LASTEXITCODE -ne 0) {
    Write-Warning "USB install blocked on $brand $model ($serial) -> pushing APK to /sdcard/Download/Forma.apk"
    & adb.exe -s $serial push "$dest" /sdcard/Download/Forma.apk
    if ($LASTEXITCODE -eq 0) {
      & adb.exe -s $serial shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/Forma.apk | Out-Null
      Write-Host "PUSHED: /sdcard/Download/Forma.apk (MediaScanner refreshed) on $brand $model" -ForegroundColor Yellow
    }
    continue
  }
  & adb.exe -s $serial shell am start -n cz.forma.denik/.MainActivity | Out-Null
  Write-Host "OK: Installed and launched on $brand $model ($serial)" -ForegroundColor Green
}
