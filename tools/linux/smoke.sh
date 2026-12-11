#!/usr/bin/env bash
# 设备端冒烟测试（Linux 版，对应 smoke.ps1）：推面板 → 重启 App → 点一个灯 → 检查日志
# 用法：tools/linux/smoke.sh [--serial S]
# 退出码 0 = 全部通过。截图存到 build/smoke-*.png
# 注意：点卡片用的是固定像素坐标（与 smoke.ps1 一致，按 1024×768 CSS / 2048×1536 物理标定），
#       换分辨率会点错——REFACTOR §4.E 已列为待办（改 uiautomator/按标签定位）。
set -uo pipefail
TOOLS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$TOOLS_DIR/../.." && pwd)"
cd "$ROOT"

SERIAL=""
while [ $# -gt 0 ]; do
  case "$1" in
    --serial|-Serial) SERIAL="${2:?}"; shift ;;
    *) echo "未知参数: $1" >&2; exit 1 ;;
  esac
  shift
done
[ -n "$SERIAL" ] && HC_DEVICE="$SERIAL"
. "$TOOLS_DIR/env.sh" || exit 1
hc_pick_device || exit 1

mkdir -p "$ROOT/build"
FAILS=0
check() { # check <0|1> <名称> [详情]
  if [ "$1" = 1 ]; then
    printf '  PASS  %s\n' "$2"
  else
    printf '  FAIL  %s' "$2"
    [ -n "${3:-}" ] && printf '  -> %s' "$3"
    printf '\n'
    FAILS=$((FAILS+1))
  fi
}

echo '=== 1. 设备在线 ==='
dev=$("$HC_ADB" devices | tail -n +2)
if echo "$dev" | grep -q "device$"; then check 1 "adb 能看到设备"; else check 0 "adb 能看到设备" "$dev"; fi

echo '=== 2. 推面板并重启 App ==='
# 推完面板后清日志再重新拉起（与 smoke.ps1 同序：清日志之后的 boot 日志才是本轮的）
"$TOOLS_DIR/push.sh" >/dev/null 2>&1
"$HC_ADB" logcat -c >/dev/null 2>&1 || true
"$HC_ADB" shell am force-stop com.homecontrol.panel >/dev/null 2>&1
"$HC_ADB" shell am start -n com.homecontrol.panel/.MainActivity >/dev/null 2>&1
sleep 6

log=$("$HC_ADB" logcat -d 2>/dev/null | tr -d '\r')
if echo "$log" | grep -q "page finished:"; then check 1 "面板页面加载完成"; else check 0 "面板页面加载完成"; fi
if echo "$log" | grep -qE "Uncaught|SyntaxError|JSBERR"; then
  check 0 "无 JS 语法/运行错误" "$(echo "$log" | grep -E 'JSBERR|Uncaught|SyntaxError' | head -2 | tr '\n' ' ')"
else
  check 1 "无 JS 语法/运行错误"
fi

focus=$("$HC_ADB" shell dumpsys window 2>/dev/null | tr -d '\r' | grep -m1 "mCurrentFocus")
if echo "$focus" | grep -q "com.homecontrol.panel"; then check 1 "前台是壳 App"; else check 0 "前台是壳 App" "$focus"; fi

echo '=== 3. 点卡片（找一张 light/switch 卡）==='
# 熄屏保护：先确认屏幕亮着
"$HC_ADB" shell input keyevent 224 >/dev/null 2>&1
sleep 0.6
"$HC_ADB" logcat -c >/dev/null 2>&1 || true
# 首选 CDP 精确点击（不依赖分辨率/方向，REFACTOR §4.E）；CDP 不通时退回固定坐标
if tap_entity=$(HC_DEVICE="$HC_DEVICE" node "$TOOLS_DIR/smoke-tap.js" "$HC_DEVICE" 2>/dev/null); then
  echo "  （经 CDP 点了 $tap_entity）"
else
  echo "  CDP 点击不可用，退回固定像素坐标（smoke.ps1 老坐标，换方向可能点错）"
  "$HC_ADB" shell input swipe 1024 300 1026 302 120 >/dev/null 2>&1
  sleep 0.7
  "$HC_ADB" shell input swipe 779 788 781 790 150 >/dev/null 2>&1
fi
sleep 1.5
log2=$("$HC_ADB" logcat -d 2>/dev/null | tr -d '\r')
if echo "$log2" | grep -q "ACT toggle "; then
  check 1 "点击触发了一次操作（logcat: ACT toggle …）"
else
  check 0 "点击触发了一次操作" "$(echo "$log2" | grep -E 'ACT |JSBERR' | head -3 | tr '\n' ' ')"
fi
if echo "$log2" | grep -q "JSBERR"; then check 0 "点击后无 JS 报错"; else check 1 "点击后无 JS 报错"; fi

echo '=== 4. 截图存档 ==='
"$HC_ADB" shell screencap -p /sdcard/smoke-home.png >/dev/null 2>&1
"$HC_ADB" pull /sdcard/smoke-home.png "$ROOT/build/smoke-home.png" >/dev/null 2>&1
# Windows 版会旋转 270°（System.Drawing），Linux 无此依赖，存原始方向
if [ -f "$ROOT/build/smoke-home.png" ]; then
  echo "  build/smoke-home.png"
  "$HC_ADB" shell rm /sdcard/smoke-home.png >/dev/null 2>&1 || true
else
  echo "  截图 pull 失败"
fi

if [ "$FAILS" -eq 0 ]; then echo ""; echo "SMOKE PASS"; exit 0; else echo ""; echo "$FAILS 项失败"; exit 1; fi