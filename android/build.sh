#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}"
TOOLS="$SDK/build-tools/35.0.0"
PLATFORM="$SDK/platforms/android-35/android.jar"
for file in "$TOOLS/aapt2" "$TOOLS/d8" "$TOOLS/apksigner" "$PLATFORM"; do
  [[ -e "$file" ]] || { echo "缺少 Android SDK 35 或 Build Tools 35.0.0: $file" >&2; exit 1; }
done
mkdir -p build/classes build/dex
javac --release 8 -classpath "$PLATFORM" -d build/classes src/cn/edu/campusrunning/MainActivity.java
jar cf build/classes.jar -C build/classes .
"$TOOLS/d8" --min-api 26 --lib "$PLATFORM" --output build/dex build/classes.jar
"$TOOLS/aapt2" link -I "$PLATFORM" --manifest AndroidManifest.xml -o build/base.apk
cp build/base.apk build/unsigned.apk
(cd build/dex && zip -q ../unsigned.apk classes.dex)
"$TOOLS/zipalign" -f 4 build/unsigned.apk build/aligned.apk
KEY="$PWD/build/local-dev.keystore"
if [[ ! -f "$KEY" ]]; then
  keytool -genkeypair -noprompt -alias campus -keystore "$KEY" -storepass android -keypass android -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=Campus Run Local Development"
fi
"$TOOLS/apksigner" sign --ks "$KEY" --ks-pass pass:android --key-pass pass:android --out build/校园跑-本机联调.apk build/aligned.apk
"$TOOLS/apksigner" verify --verbose build/校园跑-本机联调.apk
