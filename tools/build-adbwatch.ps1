# Build the standalone ADB watchdog APK (separate program, NOT part of the
# HomeControl panel app). Pipeline mirrors tools/build.ps1:
# aapt2 -> javac -> d8 -> zip dex -> zipalign -> apksigner (tools/debug.keystore).
#
# Usage:  powershell -ExecutionPolicy Bypass -File tools\build-adbwatch.ps1
# Output: dist\adb-watchdog.apk
[CmdletBinding()]
param(
    [int]$VersionCode = 1,
    [string]$VersionName = "1.0"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "env.ps1")
$bt = $BuildTools
$androidJar = $AndroidJar
$javac = $Javac
$javaHome = $JavaHome
$env:JAVA_HOME = $javaHome
$env:PATH = "$javaHome\bin;$bt;$env:PATH"

$b = Join-Path $root "build-adbwatch"
$dist = Join-Path $root "dist"
foreach ($stale in @($b, (Join-Path $dist "adb-watchdog.apk"))) {
    if (Test-Path $stale) { Remove-Item $stale -Recurse -Force -ErrorAction SilentlyContinue }
}
New-Item -ItemType Directory -Force "$b\classes", "$b\dex", "$b\emptyres", $dist | Out-Null

# 1. resources: none -- labels are literals in the manifest, icon is a system drawable
$resZip = Join-Path $b "res.zip"
& (Join-Path $bt "aapt2.exe") compile --dir (Join-Path $b "emptyres") -o $resZip
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }
Write-Host "[1/5] aapt2 compile ok (no resources)"

# 2. link -> base.apk
$baseApk = Join-Path $b "base.apk"
& (Join-Path $bt "aapt2.exe") link -o $baseApk -I $androidJar `
    --manifest (Join-Path $root "adb-watchdog\AndroidManifest.xml") `
    $resZip --min-sdk-version 21 --target-sdk-version 23 `
    --version-code $VersionCode --version-name $VersionName
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }
Write-Host "[2/5] aapt2 link ok"

# 3. javac
$srcs = @(Get-ChildItem (Join-Path $root "adb-watchdog\src") -Recurse -Filter *.java | ForEach-Object { $_.FullName })
& $javac -encoding UTF-8 -source 8 -target 8 -bootclasspath $androidJar -classpath $androidJar -d (Join-Path $b "classes") @srcs
if ($LASTEXITCODE -ne 0) { throw "javac failed" }
Write-Host "[3/5] javac ok"

# 4. d8
$classes = @(Get-ChildItem (Join-Path $b "classes") -Recurse -Filter *.class | ForEach-Object { $_.FullName })
& (Join-Path $bt "d8.bat") --release --min-api 21 --lib $androidJar --output (Join-Path $b "dex") @classes
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }
Write-Host "[4/5] d8 ok"

# 5. dex into apk, zipalign, sign
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$unsigned = Join-Path $b "unsigned.apk"
Copy-Item $baseApk $unsigned -Force
$dex = Join-Path $b "dex\classes.dex"
if (-not (Test-Path $dex)) { throw "d8 produced no classes.dex" }
$zip = [System.IO.Compression.ZipFile]::Open($unsigned, [System.IO.Compression.ZipArchiveMode]::Update)
$entry = $zip.CreateEntry("classes.dex")
$s = [System.IO.File]::OpenRead($dex)
$d = $entry.Open()
$s.CopyTo($d)
$d.Dispose()
$s.Dispose()
$zip.Dispose()

$aligned = Join-Path $b "aligned.apk"
& (Join-Path $bt "zipalign.exe") -f 4 $unsigned $aligned
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }
$out = Join-Path $dist "adb-watchdog.apk"
Copy-Item $aligned $out -Force
$ks = Join-Path $root "tools\debug.keystore"
& (Join-Path $bt "apksigner.bat") sign --ks $ks --ks-pass pass:android --key-pass pass:android $out
if ($LASTEXITCODE -ne 0) { throw "apksigner failed" }
Write-Host ("[5/5] signed: " + $out + " (v" + $VersionName + "/" + $VersionCode + ")")