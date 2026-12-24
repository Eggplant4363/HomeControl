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

# Launch the UI once. Two reasons: (1) Android keeps never-launched apps in the
# "stopped state" and does NOT deliver BOOT_COMPLETED to stopped apps; (2) the
# service is not exported, so `am startservice` from shell cannot start it --
# but opening the activity starts it (same-app call), and the boot receiver can
# too. So one open = watchdog running + boot persistence armed.
& $adb -s $Serial shell am start -n com.homecontrol.adbwatch/.MainActivity | Out-Null
Start-Sleep -Seconds 7
& $adb -s $Serial shell "logcat -d -s HcAdbWatch hc-adbd | tail -6"
Write-Host "installed + started. Watchdog checks adbd every 60s and on every boot."