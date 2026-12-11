#!/usr/bin/env bash
# 手工构建 APK（Linux 版，对应 build.ps1）：aapt2 -> javac -> d8 -> zip -> zipalign -> apksigner。
# 无 Gradle，只依赖 Android SDK build-tools 和 JDK 17。
# 用法：
#   tools/linux/build.sh                                  # debug 变体（含假 HA），默认版本 133 / 0.7.96
#   tools/linux/build.sh --version-code 134 --version-name "0.7.97"
#                                                       # 发新包：versionCode +1、versionName 只进补丁位
#                                                       # （装到已装更高 versionCode 的设备上会
#                                                       #   INSTALL_FAILED_VERSION_DOWNGRADE）
#   tools/linux/build.sh --variant release               # 正式包：不含 MockHaServer
#   tools/linux/build.sh --out-name homecontrol-release.apk
set -euo pipefail
TOOLS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$TOOLS_DIR/../.." && pwd)"

OUT_NAME="homecontrol.apk"
VERSION_CODE=134
VERSION_NAME="0.7.97"
VARIANT="debug"
while [ $# -gt 0 ]; do
  case "$1" in
    --out-name) OUT_NAME="${2:?}"; shift ;;
    --version-code) VERSION_CODE="${2:?}"; shift ;;
    --version-name) VERSION_NAME="${2:?}"; shift ;;
    --variant) VARIANT="${2:?}"; shift ;;
    *) echo "未知参数: $1（可用：--out-name --version-code --version-name --variant debug|release）" >&2; exit 1 ;;
  esac
  shift
done

. "$TOOLS_DIR/env.sh" || exit 1

if [ "$VARIANT" != "debug" ] && [ "$VARIANT" != "release" ]; then echo "variant must be debug or release" >&2; exit 1; fi

# --- 依赖解析（对应 env.ps1 的 $BuildTools/$AndroidJar/$Javac/$Keytool）---
BUILD_TOOLS="${HC_BUILD_TOOLS:-}"
if [ -z "$BUILD_TOOLS" ] && [ -n "${HC_ANDROID_SDK:-}" ] && [ -d "$HC_ANDROID_SDK/build-tools" ]; then
  BUILD_TOOLS=$(ls -1 "$HC_ANDROID_SDK/build-tools" | sort -V | tail -1)
  [ -n "$BUILD_TOOLS" ] && BUILD_TOOLS="$HC_ANDROID_SDK/build-tools/$BUILD_TOOLS"
fi
ANDROID_JAR="${HC_ANDROID_SDK:+$HC_ANDROID_SDK/platforms/android-34/android.jar}"
if [ ! -f "$ANDROID_JAR" ] && [ -d "${HC_ANDROID_SDK:-/nonexist}/platforms" ]; then
  ANDROID_JAR="$(ls -d "$HC_ANDROID_SDK"/platforms/*/ 2>/dev/null | sort -V | tail -1)android.jar"
fi
JAVAC="${HC_JAVA_HOME:+$HC_JAVA_HOME/bin/javac}"
KEYTOOL="${HC_JAVA_HOME:+$HC_JAVA_HOME/bin/keytool}"

for p in "$BUILD_TOOLS/aapt2" "$BUILD_TOOLS/d8" "$BUILD_TOOLS/zipalign" "$BUILD_TOOLS/apksigner" "$ANDROID_JAR" "$JAVAC" "$KEYTOOL"; do
  [ -f "$p" ] || { echo "缺少构建依赖: $p（设 HC_ANDROID_SDK / HC_BUILD_TOOLS / HC_JAVA_HOME）" >&2; exit 1; }
done

export JAVA_HOME="$HC_JAVA_HOME"
export PATH="$HC_JAVA_HOME/bin:$BUILD_TOOLS:$PATH"

# 上一次的产物先删掉，避免 apksigner 往旧 APK 上叠写新的 v2 摘要
rm -f "$ROOT/dist/$OUT_NAME"

# debug 与 release 的 javac 源不同（debug 多 app/src_debug），中间目录也分开，
# 免得上一轮的 .class 被一起 dex 进去（REFACTOR §5 踩过）
if [ "$VARIANT" = "release" ]; then B="$ROOT/build-release"; else B="$ROOT/build"; fi
DIST="$ROOT/dist"
rm -rf "$B"
mkdir -p "$B/res" "$B/classes" "$B/dex" "$B/gen" "$DIST"

# 1. 把面板 + TLS 锚拷进 assets/（assets 是构建产物，不进 git）
ASSETS="$ROOT/app/assets"
rm -rf "$ASSETS"
mkdir -p "$ASSETS/panel" "$ASSETS/certs"
cp -r "$ROOT"/panel/. "$ASSETS/panel/"
cp "$ROOT"/app/certs/*.pem "$ASSETS/certs/"
echo "[1/7] panel + certs copied into assets"

# 2. resources
"$BUILD_TOOLS/aapt2" compile --dir "$ROOT/app/res" -o "$B/res.zip"
echo "[2/7] aapt2 compile ok"

# 3. link -> base.apk (+ R.java)
BASE_APK="$B/base.apk"
"$BUILD_TOOLS/aapt2" link \
  -o "$BASE_APK" \
  -I "$ANDROID_JAR" \
  --manifest "$ROOT/app/AndroidManifest.xml" \
  -A "$ASSETS" \
  --java "$B/gen" \
  --min-sdk-version 21 \
  --target-sdk-version 22 \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  "$B/res.zip"
echo "[3/7] aapt2 link ok"

# 3b. Windows 的 aapt2 会把资产条目名写成 '\'（Android 只认 '/'）；Linux 不会，
#     但照旧检查一遍，条目名里出现反斜杠就直接失败（对应 build.ps1 的第 3b 步）
bad_entries=$(unzip -l "$BASE_APK" | grep -c '\\' || true)
if [ "$bad_entries" -gt 0 ]; then
  echo "资产条目名含反斜杠（$bad_entries 条），Linux 构建不应出现——检查 aapt2 版本" >&2
  exit 1
fi
echo "[3b/7] asset entry names ok (0 backslash)"

# 4. java（release 不编 app/src_debug：正式包里不该有假 HA）
SRC_LIST="$B/sources.txt"
find "$ROOT/app/src" -name '*.java' > "$SRC_LIST"
[ "$VARIANT" = "debug" ] && find "$ROOT/app/src_debug" -name '*.java' >> "$SRC_LIST"
R_JAVA="$B/gen/com/homecontrol/panel/R.java"
[ -f "$R_JAVA" ] && echo "$R_JAVA" >> "$SRC_LIST"
"$JAVAC" -encoding UTF-8 -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -classpath "$ANDROID_JAR" -d "$B/classes" @"$SRC_LIST" 2>&1 | grep -v "obsolete\|warning" || true
[ -d "$B/classes/com/homecontrol/panel" ] || { echo "javac failed" >&2; exit 1; }
echo "[4/7] javac ok"

# 5. dex
CLASS_LIST="$B/classes.txt"
find "$B/classes" -name '*.class' > "$CLASS_LIST"
"$BUILD_TOOLS/d8" --release --min-api 21 --lib "$ANDROID_JAR" --output "$B/dex" @"$CLASS_LIST"
[ -f "$B/dex/classes.dex" ] || { echo "d8 failed" >&2; exit 1; }
echo "[5/7] d8 ok"

# 6. classes.dex 进 apk
UNSIGNED="$B/unsigned.apk"
cp "$BASE_APK" "$UNSIGNED"
if command -v zip >/dev/null 2>&1; then
  (cd "$B/dex" && zip -q -X -j "$UNSIGNED" classes.dex)
else
  python3 - "$UNSIGNED" "$B/dex/classes.dex" <<'EOF'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(dex, 'classes.dex')
EOF
fi
echo "[6/7] classes.dex packed"

# 7. align + sign
ALIGNED="$B/aligned.apk"
"$BUILD_TOOLS/zipalign" -f 4 "$UNSIGNED" "$ALIGNED"

KS="$ROOT/tools/debug.keystore"
if [ ! -f "$KS" ]; then
  "$KEYTOOL" -genkeypair -keystore "$KS" -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug,O=Android,C=US"
fi
OUT="$DIST/$OUT_NAME"
"$BUILD_TOOLS/apksigner" sign --ks "$KS" --ks-pass pass:android --key-pass pass:android \
  --min-sdk-version 21 --out "$OUT" "$ALIGNED"

SIZE=$(( $(stat -c %s "$OUT") / 1024 ))
echo "[7/7] signed: $OUT ($SIZE KB)"