#!/usr/bin/env bash
# 上墙验收（Linux 版，对应 verify.ps1）：
# 设备在线 -> 应用在 -> 默认桌面是面板 -> [可选] 重启后自动拉起 -> 无脚本错误 -> 报告 + 截图
# 用法：tools/linux/verify.sh [--serial S] [--reboot]
#   --reboot  包含「重启后自动拉起」检查。默认不重启（REFACTOR §4.E：reboot 是破坏性动作，
#             要显式开关）。注意：网络 adb 重启后不一定还在（除非平板开着「网络 ADB」持久开关），
#             重启前确认这一点，否则会失联只能长按电源键。
set -uo pipefail
TOOLS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$TOOLS_DIR/../.." && pwd)"

SERIAL=""; REBOOT=0
while [ $# -gt 0 ]; do
  case "$1" in
    --serial|-Serial) SERIAL="${2:?}"; shift ;;
    --reboot|-Reboot) REBOOT=1 ;;
    *) echo "未知参数: $1（可用：--serial S --reboot）" >&2; exit 1 ;;
  esac
  shift
done
[ -n "$SERIAL" ] && HC_DEVICE="$SERIAL"
. "$TOOLS_DIR/env.sh" || exit 1

REPORT="$ROOT/docs/verify-report.md"
mkdir -p "$ROOT/build" "$ROOT/docs/screens"
RESULTS=()   # 每行：name|ok|detail
STARTED=$(date '+%Y-%m-%d %H:%M:%S')

add_result() { # add_result <名称> <0|1> <详情>
  local mark=FAIL; [ "$2" = 1 ] && mark=PASS
  RESULTS+=("$1|$mark|$3")
  printf '[%s] %s -- %s\n' "$mark" "$1" "$3"
}
adbsh() { "$HC_ADB" shell "$@" 2>/dev/null | tr -d '\r'; }
focus() {
  adbsh dumpsys window | grep -m1 "mCurrentFocus" | grep -oE "[A-Za-z0-9_.]+/[A-Za-z0-9_.]+" | head -1
}

echo '=== 1. 设备在线 ==='
model=$(adbsh getprop ro.product.model)
if [ -n "$model" ] && hc_pick_device; then
  add_result "设备在线" 1 "$model（$HC_DEVICE）"
else
  add_result "设备在线" 0 "$model"
  echo "（设备不在线，后续检查跳过）"
  RESULTS+=("|FAIL|")   # 占位让报告仍生成
fi

if hc_pick_device 2>/dev/null; then
  echo '=== 2. 应用已安装 ==='
  pkg=$(adbsh dumpsys package com.homecontrol.panel)
  ver=$(echo "$pkg" | grep -m1 -oE "versionName=[^ ]+" | cut -d= -f2)
  if [ -n "$ver" ]; then add_result "中控屏已安装" 1 "versionName=$ver"; else add_result "中控屏已安装" 0 "未安装"; fi

  echo '=== 3. 默认桌面 ==='
  adbsh input keyevent 3 >/dev/null
  sleep 3
  f=$(focus)
  if [[ "$f" == com.homecontrol.panel/* ]]; then add_result "按 HOME 进入面板" 1 "$f"; else add_result "按 HOME 进入面板" 0 "$f"; fi

  if [ "$REBOOT" = 1 ]; then
    echo '=== 4. 重启后自动拉起（约 40-70 秒）==='
    echo "  !! 网络 adb 重启后可能失联（需平板开「网络 ADB」持久开关），失联只能长按电源键"
    reboot_at=$(date +%s)
    adbsh reboot >/dev/null
    sleep 5
    "$HC_ADB" wait-for-device >/dev/null 2>&1
    booted=0
    for _ in $(seq 1 60); do
      bc=$(adbsh getprop sys.boot_completed)
      [ "$bc" = 1 ] && { booted=1; break; }
      sleep 2
    done
    add_result "系统启动完成" "$booted" "sys.boot_completed=$booted"
    f2=""; waited=0
    while [ "$waited" -lt 90 ]; do
      f2=$(focus)
      [[ "$f2" == com.homecontrol.panel/* ]] && break
      sleep 1; waited=$((waited+1))
    done
    to_panel=$(( $(date +%s) - reboot_at ))
    if [[ "$f2" == com.homecontrol.panel/* ]]; then
      add_result "重启后自动拉起面板" 1 "$f2，重启后 $to_panel 秒出现"
    else
      add_result "重启后自动拉起面板" 0 "$f2"
    fi
    wake=$(adbsh dumpsys power)
    if echo "$wake" | grep -q "mWakefulness=Awake"; then
      add_result "屏幕保持唤醒" 1 "mWakefulness=Awake"
    else
      add_result "屏幕保持唤醒" 0 "$(echo "$wake" | grep -m1 mWakefulness)"
    fi
  else
    echo '=== 4. 重启检查（跳过：加 --reboot 才执行；网络 adb 重启后可能失联）==='
    add_result "重启后自动拉起面板" 1 "SKIPPED（未加 --reboot）"
  fi

  echo '=== 5. 运行状态 ==='
  mem=$(adbsh dumpsys meminfo com.homecontrol.panel)
  pss=$(echo "$mem" | grep -m1 -E "TOTAL" | grep -oE "[0-9]+" | head -1)
  if [ -n "$pss" ] && [ "$pss" -lt 200000 ] 2>/dev/null; then
    add_result "面板内存占用" 1 "PSS $((pss/1024)).$(( (pss%1024)*10/1024 )) MB"
  elif [ -n "$pss" ]; then
    add_result "面板内存占用" 0 "PSS $((pss/1024)) MB"
  else
    add_result "面板内存占用" 0 "未知（dumpsys meminfo 没给 TOTAL）"
  fi

  # 开机后 DHCP 要几秒到几十秒，轮询到拿到非 0.0.0.0 的地址为止
  ip=""
  for _ in $(seq 1 15); do
    nf=$(adbsh netcfg 2>/dev/null || true)
    cand=$(echo "$nf" | grep -m1 "wlan0" | grep -oE "([0-9]+\.){3}[0-9]+" | head -1)
    [ -n "$cand" ] && [ "$cand" != "0.0.0.0" ] && { ip="$cand"; break; }
    cand=$(adbsh "ip -4 addr show wlan0" 2>/dev/null | grep -oE "([0-9]+\.){3}[0-9]+" | head -1)
    [ -n "$cand" ] && [ "$cand" != "127.0.0.1" ] && { ip="$cand"; break; }
    sleep 2
  done
  if [ -n "$ip" ]; then add_result "设备已连网" 1 "wlan0 $ip"; else add_result "设备已连网" 0 "wlan0 无地址"; fi

  echo '=== 6. 运行期错误 ==='
  errs=$("$HC_ADB" logcat -d 2>/dev/null)
  bad=$(echo "$errs" | grep -E "JSBERR|Uncaught|SyntaxError|FATAL EXCEPTION" | head -5)
  nbad=$(echo "$errs" | grep -cE "JSBERR|Uncaught|SyntaxError|FATAL EXCEPTION" || true)
  if [ "$nbad" -eq 0 ]; then add_result "无脚本错误/崩溃" 1 "命中 0 条"; else add_result "无脚本错误/崩溃" 0 "命中 $nbad 条: $(echo "$bad" | head -2 | tr '\n' ' ')"; fi

  echo '=== 7. 截图存档 ==='
  adbsh screencap -p /sdcard/verify.png >/dev/null
  if "$HC_ADB" pull /sdcard/verify.png "$ROOT/build/verify.png" >/dev/null 2>&1 && [ -f "$ROOT/build/verify.png" ]; then
    # Windows 版会旋转 270°（System.Drawing），Linux 无此依赖，存原始方向
    cp -f "$ROOT/build/verify.png" "$ROOT/docs/screens/panel-verify.png"
    add_result "截图存档" 1 "docs/screens/panel-verify.png（原始方向，未旋转）"
    adbsh rm /sdcard/verify.png >/dev/null
  else
    add_result "截图存档" 0 "pull failed"
  fi
fi

# --- 写报告 ---
FAILED=0
{
  echo '# 上墙验收报告'
  echo ''
  echo "- 时间：$STARTED"
  echo "- 设备：${model:-未知}${HC_DEVICE:+（$HC_DEVICE）}"
  echo "- 应用：com.homecontrol.panel ${ver:-未知}"
  echo ''
  echo '| 检查项 | 结果 | 详情 |'
  echo '| --- | --- | --- |'
  for r in "${RESULTS[@]}"; do
    IFS='|' read -r n m d <<< "$r"
    echo "| $n | $m | $d |"
    [ "$m" = FAIL ] && FAILED=$((FAILED+1))
  done
  echo ''
  if [ "$FAILED" -eq 0 ]; then echo '**结论：全部通过**'; else echo "**结论：$FAILED 项未通过**"; fi
} > "$REPORT"

echo ''
if [ "$FAILED" -eq 0 ]; then echo 'VERIFY PASS'; exit 0; else echo "VERIFY FAIL ($FAILED)"; exit 1; fi