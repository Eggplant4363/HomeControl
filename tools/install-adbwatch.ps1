# One-time install of the standalone ADB watchdog on the tablet.
# After this, adbd TCP 5555 repairs itself (boot receiver + 60s check via root).
#
# Usage: powershell -ExecutionPolicy Bypass -File tools\install-adbwatch.ps1
#        (optional) -Serial 10.10.1.228:5555
param([string]$Serial = "10.10.1.228:5555")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "env.ps1")
$adb = $Adb
$apk = Join-Path $root "dist\adb-watchdog.apk"
if (-not (Test-Path $apk)) { throw "APK missing -- run tools\build-adbwatch.ps1 first" }

Write-Host ("installing to " + $Serial + " ...")
& $adb -s $Serial install -r $apk
if ($LASTEXITCODE -ne 0) { throw "install failed (is the tablet reachable? adb devices)" }

& $adb -s $Serial shell am startservice -n com.homecontrol.adbwatch/.WatchService | Out-Null
Start-Sleep -Seconds 6
& $adb -s $Serial shell "logcat -d -t 20 -s HcAdbWatch"
Write-Host "installed + started. Watchdog checks adbd every 60s and on every boot."