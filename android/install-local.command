#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
ADB="${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}/platform-tools/adb"
APK="build/校园跑-本机联调.apk"
if [[ ! -x "$ADB" ]]; then
  echo "未找到 adb。请先安装 Android Platform-Tools。" >&2
  exit 1
fi
if [[ ! -f "$APK" ]]; then
  ./build.sh
fi
if ! "$ADB" get-state 2>/dev/null | grep -qx device; then
  echo "请用 USB 连接一台 Android 手机，打开 USB 调试，并在手机上允许此电脑调试。" >&2
  "$ADB" devices -l
  exit 1
fi
curl -fsS http://127.0.0.1:8765/ >/dev/null
"$ADB" reverse tcp:8765 tcp:8765
"$ADB" install -r "$APK"
"$ADB" shell am start -n cn.edu.campusrunning/.MainActivity
