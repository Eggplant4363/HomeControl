# SuperSU 授权工具：把「默认操作」设为「允许」，让 App 请求 root 时自动放行，
# 重装 APK 后不用每次再点弹窗（弹窗在锁屏/熄屏/没人点时几秒就被拒）。
# 全程 uiautomator dump 按文本定位，不依赖固定像素坐标。
# 用法: powershell -ExecutionPolicy Bypass -File .\tools\grant-root.ps1 [-Serial 10.10.1.228:5555]
param([string]$Serial = '')

$ErrorActionPreference = 'Continue'
$root = (Split-Path -Parent $PSScriptRoot)
. (Join-Path $PSScriptRoot 'env.ps1')
if (-not $Serial) { $Serial = if ($env:HC_DEVICE) { $env:HC_DEVICE } else { $Device } }
$adb = $Adb
$env:ANDROID_SERIAL = $Serial

function Adb([string]$a) {
  $o = & cmd /c ('"' + $adb + '" -s ' + $Serial + ' ' + $a + ' 2>nul')
  return (($o | Out-String).Trim())
}
function AdbShell([string]$a) {
  $o = & cmd /c ('"' + $adb + '" -s ' + $Serial + ' shell ' + $a + ' 2>nul')
  return (($o | Out-String).Trim())
}

function Dump-Ui {
  $tmp = Join-Path $env:TEMP ('hc-ui-' + (Get-Date -UFormat %s) + '.xml')
  AdbShell 'uiautomator dump /sdcard/ui.xml' | Out-Null
  & cmd /c ('"' + $adb + '" -s ' + $Serial + ' exec-out cat /sdcard/ui.xml > "' + $tmp + '" 2>nul')
  $doc = $null
  if (Test-Path $tmp) {
    try { $doc = ([xml](Get-Content $tmp -Raw -Encoding UTF8)) } catch { $doc = $null }
    Remove-Item $tmp -ErrorAction SilentlyContinue
  }
  return $doc
}

# 按文本找节点中心点（text 或 content-desc 匹配）
function Find-Center($doc, [string[]]$texts) {
  if (-not $doc) { return $null }
  foreach ($n in $doc.SelectNodes('//node')) {
    $t = $n.GetAttribute('text'); $d = $n.GetAttribute('content-desc')
    foreach ($s in $texts) {
      if ($t -like ('*' + $s + '*') -or $d -like ('*' + $s + '*')) {
        $b = $n.GetAttribute('bounds')
        if ($b -match '(\d+),(\d+)\]\[(\d+),(\d+)\]') {
          $x = ([int]$Matches[1] + [int]$Matches[3]) / 2
          $y = ([int]$Matches[2] + [int]$Matches[4]) / 2
          return @([int]$x, [int]$y)
        }
      }
    }
  }
  return $null
}

Write-Host ('=== grant-root: ' + $Serial + ' ===')

# 1. 设备在线
$model = AdbShell 'getprop ro.product.model'
if (-not $model) { Write-Host '[FAIL] 设备不在线'; exit 1 }
Write-Host ('[OK] 设备在线: ' + $model)

# 2. SuperSU 已安装
$pkg = AdbShell 'pm list packages'
if ($pkg -notmatch 'eu\.chainfire\.supersu') { Write-Host '[FAIL] 未安装 SuperSU'; exit 1 }
Write-Host '[OK] SuperSU 已安装'

# 3. 打开 SuperSU 设置页
AdbShell 'am start -n eu.chainfire.supersu/.MainActivity' | Out-Null
Start-Sleep -Seconds 2
$doc = Dump-Ui
$tab = Find-Center $doc @('设置', 'Settings')
if (-not $tab) { Write-Host '[FAIL] 找不到 SuperSU 设置标签'; exit 1 }
AdbShell ('input tap ' + $tab[0] + ' ' + $tab[1]) | Out-Null
Start-Sleep -Seconds 1

# 4. 读「默认操作」当前值
$doc = Dump-Ui
$row = Find-Center $doc @('[ 允许 ]', '[ Allow ]')
if ($row) {
  Write-Host '[OK] 默认操作已是「允许」，无需修改'
} else {
  $btn = Find-Center $doc @('[ 提示 ]', '[ Prompt ]', '[ 拒绝 ]', '[ Deny ]')
  if (-not $btn) { $btn = Find-Center $doc @('默认操作', 'Default action') }
  if (-not $btn) { Write-Host '[FAIL] 找不到「默认操作」行'; exit 1 }
  AdbShell ('input tap ' + $btn[0] + ' ' + $btn[1]) | Out-Null
  Start-Sleep -Seconds 1
  $doc = Dump-Ui
  $allow = Find-Center $doc @('选择默认操作', 'Select Default Action')
  if ($allow) { Write-Host '[FAIL] 对话框未打开'; exit 1 }
  $opt = Find-Center $doc @('允许', 'Allow')
  if (-not $opt) { Write-Host '[FAIL] 找不到「允许」选项'; exit 1 }
  AdbShell ('input tap ' + $opt[0] + ' ' + $opt[1]) | Out-Null
  Start-Sleep -Seconds 1
  $doc = Dump-Ui
  if (-not (Find-Center $doc @('[ 允许 ]', '[ Allow ]'))) { Write-Host '[FAIL] 修改后校验失败'; exit 1 }
  Write-Host '[OK] 默认操作已改为「允许」'
}

# 5. 回到桌面，验证 App 能拿到 root（重启 App 清掉 hasRoot 缓存）
AdbShell 'input keyevent KEYCODE_HOME' | Out-Null
AdbShell 'am force-stop com.homecontrol.panel' | Out-Null
Start-Sleep -Seconds 1
AdbShell 'am start -n com.homecontrol.panel/.MainActivity' | Out-Null
Start-Sleep -Seconds 6

$verify = Join-Path $root 'backup\tmp\grant-root-verify.js'
New-Item -ItemType Directory -Force -Path (Join-Path $root 'backup\tmp') | Out-Null
@'
'use strict';
const cdp = require('../../tools/lib/cdp');
(async () => {
  const { ws } = await cdp.connectWebView({ serial: process.argv[2] });
  const r = await cdp.evaluate(ws, 'String(AndroidBridge.hasRoot())');
  console.log(r);
  cdp.closeAll(ws);
})().catch(() => { console.log('false'); process.exit(1); });
'@ | Set-Content -Path $verify -Encoding UTF8
$ok = (& node $verify $Serial | Out-String).Trim()
if ($ok -eq 'true') {
  Write-Host '[OK] App hasRoot = true，root 授权链路已打通'
  Write-Host '=== GRANT OK：以后重装 APK 不再需要手动点「允许」 ==='
} else {
  Write-Host ('[FAIL] App hasRoot = ' + $ok + '（检查 debug.flag 是否存在、WebView 是否可调试）')
  exit 1
}