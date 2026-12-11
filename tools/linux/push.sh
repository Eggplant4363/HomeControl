#!/usr/bin/env bash
# 推面板到平板（Linux 版，对应 push.ps1）。
# 用法：
#   tools/linux/push.sh                    # 只推面板文件（开发模式：url.txt + debug.flag 都开）
#   tools/linux/push.sh --restart          # 推完并重启 App
#   tools/linux/push.sh --build --restart  # 重编 APK、安装、推面板、重启
#   tools/linux/push.sh --mock             # 推完后删掉 ha.json，回到模拟数据模式
#   tools/linux/push.sh --prod             # 正式部署：不写 url.txt / debug.flag，面板走 APK 内置资源
#   tools/linux/push.sh --serial 10.10.1.228:5555
#
# 设备号：--serial 优先，其次 $HC_DEVICE，最后 $ANDROID_SERIAL（都没有就自动探测唯一在线设备）。
# SDK/JDK/adb 的位置全部来自 tools/linux/env.sh，别在这里写死绝对路径。
set -euo pipefail
TOOLS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$TOOLS_DIR/../.." && pwd)"

BUILD=0; RESTART=0; MOCK=0; PROD=0; VERSION_CODE=0; SERIAL=""
while [ $# -gt 0 ]; do
  case "$1" in
    --build) BUILD=1 ;;
    --restart|-Restart) RESTART=1 ;;
    --mock|-Mock) MOCK=1 ;;
    --prod|-Prod) PROD=1 ;;
    --version-code) VERSION_CODE="${2:?}"; shift ;;
    --serial|-Serial) SERIAL="${2:?}"; shift ;;
    *) echo "未知参数: $1（可用：--build --restart --mock --prod --version-code N --serial S）" >&2; exit 1 ;;
  esac
  shift
done
[ -n "$SERIAL" ] && HC_DEVICE="$SERIAL"
. "$TOOLS_DIR/env.sh" || exit 1
hc_pick_device || exit 1

# 设备上的文本文件一律走 adb push（REFACTOR §5：adb shell echo 会把引号吃掉/重定向不生效）
TMPDIR_HC="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_HC"' EXIT

if [ "$BUILD" = 1 ]; then
  args=()
  [ "$VERSION_CODE" -gt 0 ] && args+=(--version-code "$VERSION_CODE")
  "$TOOLS_DIR/build.sh" "${args[@]}" || { echo "build failed" >&2; exit 1; }
  "$HC_ADB" install -r "$ROOT/dist/homecontrol.apk"
  # targetSdk 还是 22，Android 13 上存储权限必须手动给；Android 5/6（SDK<23）没有
  # 运行时权限，pm grant 反而报错，所以按 SDK 分流
  sdk=$("$HC_ADB" shell getprop ro.build.version.sdk | tr -d '\r' || echo 0)
  if [ "${sdk:-0}" -ge 23 ]; then
    "$HC_ADB" shell pm grant com.homecontrol.panel android.permission.WRITE_EXTERNAL_STORAGE >/dev/null 2>&1 || true
    "$HC_ADB" shell pm grant com.homecontrol.panel android.permission.READ_EXTERNAL_STORAGE >/dev/null 2>&1 || true
  fi
fi

if [ "$PROD" = 1 ]; then
  # 正式部署：调试通道全部关掉（CDP 端口、url.txt 劫持、假 HA）
  "$HC_ADB" shell 'rm -f /sdcard/HomeControl/debug.flag /sdcard/HomeControl/url.txt'
  echo "==> prod mode (no debug.flag / url.txt)"
else
  echo "==> push panel to /sdcard/HomeControl/panel"
  "$HC_ADB" shell 'mkdir -p /sdcard/HomeControl/panel'
  # 推目录「内容」用 panel/. 形式（REFACTOR §5：adb push <目录> <已存在目录> 会多套一层）
  "$HC_ADB" push "$ROOT/panel/." /sdcard/HomeControl/panel/ >/dev/null
  printf 'file:///sdcard/HomeControl/panel/index.html' > "$TMPDIR_HC/url.txt"
  "$HC_ADB" push "$TMPDIR_HC/url.txt" /sdcard/HomeControl/url.txt >/dev/null
  # 开发开关：CDP(:9222)、url.txt 覆盖、假 HA 都只在 debug.flag 存在时才生效
  printf 'dev' > "$TMPDIR_HC/debug.flag"
  "$HC_ADB" push "$TMPDIR_HC/debug.flag" /sdcard/HomeControl/debug.flag >/dev/null
  # 热更新信号：面板轮询这个文件的 mtime，变了就 reload（不用重启 App）
  date +%s%N > "$TMPDIR_HC/.rev"
  "$HC_ADB" push "$TMPDIR_HC/.rev" /sdcard/HomeControl/panel/.rev >/dev/null
  echo "==> .rev pushed (panel will hot-reload within 2s)"
fi

# HA 配置：项目根目录有 ha.json 就一起推上去（面板启动时读它切到真实模式）
if [ "$MOCK" = 1 ]; then
  "$HC_ADB" shell 'rm -f /sdcard/HomeControl/ha.json'
  echo "==> ha.json removed (mock data mode)"
elif [ -f "$ROOT/ha.json" ]; then
  "$HC_ADB" push "$ROOT/ha.json" /sdcard/HomeControl/ha.json >/dev/null
  echo "==> ha.json pushed (real HA mode)"
else
  echo "==> no ha.json in project root, keep whatever is on device"
fi

if [ "$RESTART" = 1 ]; then
  "$HC_ADB" shell am force-stop com.homecontrol.panel
  sleep 0.4
  "$HC_ADB" shell am start -n com.homecontrol.panel/.MainActivity >/dev/null
  sleep 3
  "$HC_ADB" logcat -d -s HomePanel:* 2>/dev/null | tail -8 || true
fi

echo "==> done"