# 共享的环境探测（Linux 版，对应 env.ps1）：adb / SDK / build-tools / JDK / 设备号。
# 用法（脚本开头）：  . "$(dirname "$0")/env.sh" || exit 1
# 之后可用： $HC_ADB、$HC_ANDROID_SDK、$HC_BUILD_TOOLS、$HC_ANDROID_JAR、$HC_JAVA_HOME
# 设备相关脚本再调：  hc_pick_device   （之后 $HC_DEVICE / $ANDROID_SERIAL 可用）
#
# 可用环境变量：HC_ADB、HC_DEVICE、HC_ANDROID_SDK、HC_BUILD_TOOLS、HC_JAVA_HOME、ANDROID_SERIAL
# 与 env.ps1 的差别：Windows 路径探测换成 Linux 常见位置；设备号缺省不再是
# emulator-5554，而是「只有一台在线设备就用它」；网络地址（host:port）不在线时
# 会自动 adb connect 一次。

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  echo "env.sh 应当被 source：. tools/linux/env.sh" >&2
  exit 1
fi

# 项目根（env.sh 在 tools/linux/ 下）：工具链优先用项目内 tools/ 里的副本（已 gitignore）
_env_self="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
_env_tools="$(dirname "$_env_self")"

# --- adb ---
if [ -z "${HC_ADB:-}" ]; then
  if command -v adb >/dev/null 2>&1; then
    HC_ADB="$(command -v adb)"
  else
    for _c in "$_env_tools/platform-tools/adb" "$HOME/platform-tools/adb" "$HOME/Android/Sdk/platform-tools/adb" /usr/bin/adb /usr/local/bin/adb; do
      [ -x "$_c" ] && { HC_ADB="$_c"; break; }
    done
  fi
fi
if [ -z "${HC_ADB:-}" ]; then
  echo "找不到 adb（设 HC_ADB 环境变量，或装 platform-tools）" >&2
  return 1
fi
export HC_ADB

# --- Android SDK / build-tools / android.jar / JDK（build.sh 用；找不到不报错，用时再查）---
if [ -z "${HC_ANDROID_SDK:-}" ]; then
  for _c in "$_env_tools/android-sdk" "$HOME/android-sdk" "$HOME/Android/Sdk" /opt/android-sdk /usr/lib/android-sdk; do
    [ -d "$_c" ] && { HC_ANDROID_SDK="$_c"; break; }
  done
fi
export HC_ANDROID_SDK

if [ -z "${HC_JAVA_HOME:-}" ]; then
  for _c in "$_env_tools/jdk17" "$HOME/jdk17" "$HOME/jdk-17" /usr/lib/jvm/default-java /usr/lib/jvm/java-17-openjdk-amd64; do
    [ -x "$_c/bin/javac" ] && { HC_JAVA_HOME="$_c"; break; }
  done
fi
export HC_JAVA_HOME

# hc_pick_device：确定目标设备。顺序：$HC_DEVICE（调用方用 --serial 写入）→ $ANDROID_SERIAL
# → 自动探测（恰好一台在线）。网络地址不在线时先 adb connect 试一次。
hc_pick_device() {
  if [ -z "${HC_DEVICE:-}" ]; then HC_DEVICE="${ANDROID_SERIAL:-}"; fi
  if [ -z "${HC_DEVICE:-}" ]; then
    local devs
    devs=$("$HC_ADB" devices | awk 'NR>1 && $2=="device" {print $1}')
    local n
    n=$(echo "$devs" | grep -c . || true)
    if [ "$n" -gt 1 ]; then
      echo "connected $n devices: $(echo $devs | tr '\n' ' ')-- 用 --serial 指定或设 HC_DEVICE" >&2
      return 1
    fi
    HC_DEVICE=$(echo "$devs" | head -1)
  fi
  # 网络地址（host:port）不在线？试一次 adb connect（平板网络调试场景）
  if [ -n "$HC_DEVICE" ] && [[ "$HC_DEVICE" == *:* ]]; then
    if ! "$HC_ADB" devices | grep -q "^${HC_DEVICE}[[:space:]]*device"; then
      echo "==> $HC_DEVICE 不在线，尝试 adb connect ..."
      "$HC_ADB" connect "$HC_DEVICE" >/dev/null 2>&1 || true
      sleep 2
    fi
  fi
  if [ -z "${HC_DEVICE:-}" ] || ! "$HC_ADB" devices | grep -q "^${HC_DEVICE}[[:space:]]*device"; then
    echo "没有在线设备。常见原因与处理：" >&2
    echo "  · 显示 offline：长按电源键 10 秒强制重启" >&2
    echo "  · 完全没有设备：确认平板开着网络调试（设置 → 开发者选项 → 网络 ADB，或先 adb tcpip 5555）" >&2
    echo "  · 手动指定：--serial 10.10.1.228:5555 或 HC_DEVICE=..." >&2
    return 1
  fi
  export ANDROID_SERIAL="$HC_DEVICE"
  export HC_DEVICE
}