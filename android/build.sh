#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}"
TOOLS="$SDK/build-tools/35.0.0"
PLATFORM="$SDK/platforms/android-35/android.jar"
for file in "$TOOLS/aapt2" "$TOOLS/d8" "$TOOLS/apksigner" "$PLATFORM"; do
  [[ -e "$file" ]] || { echo "缺少 Android SDK 35 或 Build Tools 35.0.0: $file" >&2; exit 1; }
done
mkdir -p build
STAGING="$(mktemp -d "$PWD/build/staging.XXXXXX")"
trap 'rm -rf "$STAGING"' EXIT
mkdir -p "$STAGING"/{classes,dex,assets/campus}
cp -R "${CAMPUS_ASSET_DIR:-../static}/." "$STAGING/assets/campus/"

ORIGIN="http://127.0.0.1:8765"
MANIFEST=AndroidManifest.xml
OUTPUT=build/校园跑-本机联调.apk
VERSION=1
if [[ -n "${CAMPUS_CLOUD_HOST:-}" ]]; then
  [[ "$CAMPUS_CLOUD_HOST" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*[a-zA-Z0-9]$ ]] || { echo "云端主机地址无效" >&2; exit 1; }
  CERT_DIR="${CAMPUS_CLIENT_CERT_DIR:?请提供云端联调客户端证书目录}"
  cp "$CERT_DIR/client-key.der" "$CERT_DIR/client-cert.der" "$STAGING/assets/"
  ORIGIN="https://$CAMPUS_CLOUD_HOST"
  MANIFEST="$STAGING/AndroidManifest.xml"
  sed 's/android:usesCleartextTraffic="true"/android:usesCleartextTraffic="false"/' AndroidManifest.xml > "$MANIFEST"
  OUTPUT=build/校园跑-后台跑步版.apk
  VERSION=4
fi
cat > "$STAGING/CampusEndpoint.java" <<EOF
package cn.edu.campusrunning;

final class CampusEndpoint {
    static final String ORIGIN = "$ORIGIN";
}
EOF

javac --release 8 -classpath "$PLATFORM" -d "$STAGING/classes" \
  src/cn/edu/campusrunning/*.java "$STAGING/CampusEndpoint.java"
jar cf "$STAGING/classes.jar" -C "$STAGING/classes" .
"$TOOLS/d8" --min-api 26 --lib "$PLATFORM" --output "$STAGING/dex" "$STAGING/classes.jar"
"$TOOLS/aapt2" link -I "$PLATFORM" --manifest "$MANIFEST" --version-code "$VERSION" \
  -A "$STAGING/assets" -o "$STAGING/unsigned.apk"
(cd "$STAGING/dex" && zip -q "$STAGING/unsigned.apk" classes.dex)
"$TOOLS/zipalign" -f 4 "$STAGING/unsigned.apk" "$STAGING/aligned.apk"
KEY="$PWD/build/local-dev.keystore"
if [[ ! -f "$KEY" ]]; then
  keytool -genkeypair -noprompt -alias campus -keystore "$KEY" -storepass android -keypass android -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=Campus Run Local Development"
fi
"$TOOLS/apksigner" sign --ks "$KEY" --ks-pass pass:android --key-pass pass:android --out "$OUTPUT" "$STAGING/aligned.apk"
"$TOOLS/apksigner" verify --verbose "$OUTPUT"
