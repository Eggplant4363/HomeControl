#!/usr/bin/env bash
# 一条命令把面板装到平板上（Linux 版，对应 deploy.ps1）：
# 校验设备 -> 装 APK -> 授权 -> 推送（复用 push.sh）-> 重启 -> 收尾检查。
# 用法：tools/linux/deploy.sh [--build] [--mock] [--skip-apk] [--prod] [--serial <设备号>]
#   --build     先重新构建 APK（版本号要升就单独跑 tools/linux/build.sh --version-code N）
#   --skip-apk  只改面板时不重装 APK
#   --mock      部署成模拟数据模式（删掉 HA 配置）
#   --prod      正式部署：不写 url.txt / debug.flag，CDP 与假 HA 都关着
#   --serial    多台设备时指定目标；不设则用 $HC_DEVICE（自动探测唯一在线设备）
set -uo pipefail
TOOLS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$TOOLS_DIR/../.." && pwd)"

BUILD=0; MOCK=0; SKIP_APK=0; PROD=0; SERIAL=""
while [ $# -gt 0 ]; do
  case "$1" in
    --build|-Build) BUILD=1 ;;
    --mock|-Mock) MOCK=1 ;;
    --skip-apk|-SkipApk) SKIP_APK=1 ;;
    --prod|-Prod) PROD=1 ;;
    --serial|-Serial) SERIAL="${2:?}"; shift ;;
    *) echo "未知参数: $1（可用：--build --mock --skip-apk --prod --serial S）" >&2; exit 1 ;;
  esac
  shift
done
[ -n "$SERIAL" ] && HC_DEVICE="$SERIAL"
. "$TOOLS_DIR/env.sh" || exit 1

PKG="com.homecontrol.panel"
APK="$ROOT/dist/homecontrol.apk"
FAILS=0

step() { # step <0|1> <名称> [详情]
  if [ "$1" = 1 ]; then
    printf '  OK    %s\n' "$2"
  else
    printf '  FAIL  %s\n' "$2"
    [ -n "${3:-}" ] && printf '        %s\n' "$3"
    FAILS=$((FAILS+1))
  fi
}
adbsh() { "$HC_ADB" shell "$@" 2>/dev/null | tr -d '\r'; }

echo "=== 1. 设备 ==="
if hc_pick_device; then
  step 1 "adb 能看到在线设备（$HC_DEVICE）"
else
  step 0 "adb 能看到在线设备" "$("$HC_ADB" devices | tail -n +2 | tr '\n' ' ')"
  echo ""
  echo "平板不在线。常见原因与处理："
  echo "  · 显示 offline：长按电源键 10 秒强制重启"
  echo "  · 完全没有设备：确认平板开着网络调试（设置 → 开发者选项 → 网络 ADB）"
  exit 1
fi

if [ "$BUILD" = 1 ]; then
  echo "=== 2. 构建 ==="
  "$TOOLS_DIR/build.sh" >/dev/null
  if [ -f "$APK" ]; then
    step 1 "APK 已生成（$(( $(stat -c %s "$APK") / 1024 )) KB）"
  else
    step 0 "APK 已生成" "$APK 不存在"
  fi
fi

if [ "$SKIP_APK" = 0 ]; then
  echo "=== 3. 安装 APK ==="
  r=$("$HC_ADB" install -r "$APK" 2>&1)
  if echo "$r" | grep -q "Success"; then
    # REFACTOR §5：老 adb 的安装失败不一定体现在退出码里，装完必须核对版本
    vc=$(adbsh dumpsys package "$PKG" | grep -m1 "versionCode=" | grep -oE "[0-9]+" || echo "?")
    step 1 "安装成功（versionCode=$vc）"
  else
    step 0 "安装成功" "$(echo "$r" | tail -2 | tr '\n' ' ')"
  fi
  # targetSdk 还是 22：Android 13 上存储权限必须手动给；Android 5/6（SDK<23）没有运行时权限
  sdk=$(adbsh getprop ro.build.version.sdk)
  sdk=${sdk:-0}
  if [ "$sdk" -ge 23 ] 2>/dev/null; then
    adbsh pm grant "$PKG" android.permission.WRITE_EXTERNAL_STORAGE >/dev/null || true
    adbsh pm grant "$PKG" android.permission.READ_EXTERNAL_STORAGE >/dev/null || true
    if adbsh dumpsys package "$PKG" | grep -q "android.permission.WRITE_EXTERNAL_STORAGE.*granted=true"; then
      step 1 "存储权限已授予（SDK $sdk）"
    else
      step 0 "存储权限已授予（SDK $sdk）" "granted!=true"
    fi
  else
    step 1 "SDK $sdk 无运行时权限，安装时已授予存储权限"
  fi
fi

echo "=== 4. 推送面板与配置（push.sh） ==="
push_args=()
[ "$MOCK" = 1 ] && push_args+=(--mock)
[ "$PROD" = 1 ] && push_args+=(--prod)
if "$TOOLS_DIR/push.sh" "${push_args[@]}" >/dev/null; then
  step 1 "push.sh 完成"
else
  step 0 "push.sh 完成"
fi

if [ "$PROD" = 1 ]; then
  dbg=$(adbsh ls /sdcard/HomeControl/debug.flag)
  if echo "$dbg" | grep -qi "no such file\|not found"; then
    step 1 "debug.flag 不存在（正式包不开调试）"
  else
    step 0 "debug.flag 不存在" "$dbg"
  fi
else
  url=$(adbsh cat /sdcard/HomeControl/url.txt)
  if echo "$url" | grep -q "file:///sdcard/HomeControl/panel/index.html"; then
    step 1 "url.txt 指向面板"
  else
    step 0 "url.txt 指向面板" "$url"
  fi
  dbg=$(adbsh ls /sdcard/HomeControl/debug.flag)
  if ! echo "$dbg" | grep -qi "no such file\|not found"; then
    step 1 "debug.flag 已写（CDP/url.txt/假 HA 可用）"
  else
    step 0 "debug.flag 已写" "$dbg"
  fi
fi

echo "=== 5. 重启面板 ==="
"$HC_ADB" logcat -c >/dev/null 2>&1 || true
adbsh am force-stop "$PKG" >/dev/null
adbsh am start -n "$PKG/.MainActivity" >/dev/null
# 轮询：重启后 WiFi 可能比面板晚到，最多等 40 秒再判定
n_states=-1
log=""
deadline=$((SECONDS + 40))
while [ "$SECONDS" -lt "$deadline" ]; do
  sleep 3
  log=$("$HC_ADB" logcat -d 2>/dev/null | tr -d '\r')   # adb 输出行尾是 \r\n，不去掉行尾锚点匹配不上
  line=$(echo "$log" | grep "first states" | tail -1)
  if [ -n "$line" ]; then
    n_states=$(echo "$line" | grep -oE "[0-9]+ *$" | tr -d ' ')
    [ -n "$n_states" ] && break
  fi
done
if [ "$n_states" -ge 0 ] 2>/dev/null; then
  step 1 "面板已收到 HA 状态（实体 $n_states）"
else
  step 0 "面板已收到 HA 状态" "40s 内没等到 first states"
fi

real=$(adbsh cat /sdcard/HomeControl/ha.json)
if echo "$real" | grep -q '"url"'; then
  # 编辑模式默认一张卡都不加，所以这里判「收到了多少实体」，不再要求卡片数
  if [ "${n_states:--1}" -ge 100 ] 2>/dev/null; then
    step 1 "真实 HA 数据已加载（$n_states 个实体）"
  else
    step 0 "真实 HA 数据已加载" "实体数 $n_states < 100"
  fi
else
  if [ "${n_states:--1}" -gt 0 ] 2>/dev/null && [ "${n_states:--1}" -lt 100 ] 2>/dev/null; then
    step 1 "模拟数据已加载（$n_states 个实体）"
  else
    step 0 "模拟数据已加载" "实体数 $n_states"
  fi
fi

if echo "$log" | grep -q "page finished:"; then
  step 1 "面板页面加载完成"
else
  step 0 "面板页面加载完成" "$(echo "$log" | grep -E 'JSBERR|Uncaught|SyntaxError' | head -2 | tr '\n' ' ')"
fi
if echo "$log" | grep -qE "Uncaught|SyntaxError|JSBERR"; then
  step 0 "无脚本错误" "$(echo "$log" | grep -E 'JSBERR|Uncaught|SyntaxError' | head -2 | tr '\n' ' ')"
else
  step 1 "无脚本错误"
fi
focus=$(adbsh dumpsys window | grep -m1 "mCurrentFocus")
if echo "$focus" | grep -q "$PKG"; then
  step 1 "前台是壳 App"
else
  step 0 "前台是壳 App" "$focus"
fi

echo "=== 结果 ==="
if [ "$FAILS" -eq 0 ]; then
  echo "DEPLOY OK"
  echo "下一步：长按右上角胶囊填 HA 地址与令牌（或长按左上角时间看诊断）"
  exit 0
fi
echo "DEPLOY FAIL $FAILS"
exit 1