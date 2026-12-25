#!/bin/bash
# Builds the signed WHITE DOG LIFE APK with the Android SDK's own tools.
#
#   android/build.sh
#
# Needs Node (run `npm ci` first), a JDK (17+), and ANDROID_HOME with
# platforms;android-35 and build-tools;35.0.1.
#
# Signs with WDL_KEYSTORE (password in WDL_KEYSTORE_PASSWORD, alias `whitedog`),
# or else with a key made in android/build/. Android only updates an app signed
# with the same key: keep yours, and keep it private.
# WDL_DEBUGGABLE=1 allows remote inspection, for tests only.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=$here/build
app=$here/app
: "${ANDROID_HOME:?set ANDROID_HOME to the Android SDK}"
tools=$ANDROID_HOME/build-tools/35.0.1
android_jar=$ANDROID_HOME/platforms/android-35/android.jar
version=$(sed -n 's/^ *"version": "\(.*\)".*/\1/p' "$here/../package.json" | head -1)
IFS=. read -r major minor patch <<<"$version"

rm -rf "$out/apk" "$out/gen" "$out/classes"
mkdir -p "$out/apk/assets" "$out/gen" "$out/classes"
(cd "$here/.." && node tools/build.mjs)
cp -r "$here/../dist" "$out/apk/assets/www"

"$tools/aapt2" compile --dir "$app/res" -o "$out/res.zip"
"$tools/aapt2" link -o "$out/unsigned.apk" -I "$android_jar" --manifest "$app/AndroidManifest.xml" \
  --java "$out/gen" ${WDL_DEBUGGABLE:+--debug-mode} --min-sdk-version 26 --target-sdk-version 35 \
  --version-code $((major * 10000 + minor * 100 + patch)) --version-name "$version" "$out/res.zip"
find "$app/src" "$out/gen" -name '*.java' -print0 |
  xargs -0 javac -nowarn -encoding UTF-8 --release 17 -classpath "$android_jar" -d "$out/classes"
find "$out/classes" -name '*.class' -print0 |
  xargs -0 "$tools/d8" --release --min-api 26 --lib "$android_jar" --output "$out/apk"
(cd "$out/apk" && zip -qr9 "$out/unsigned.apk" classes.dex assets)
"$tools/zipalign" -f -p 4 "$out/unsigned.apk" "$out/aligned.apk"

keystore=${WDL_KEYSTORE:-$out/whitedog.keystore}
export WDL_KEYSTORE_PASSWORD=${WDL_KEYSTORE_PASSWORD:-whitedoglife}
if [ ! -e "$keystore" ]; then
  keytool -genkeypair -keystore "$keystore" -storepass:env WDL_KEYSTORE_PASSWORD \
    -alias whitedog -keyalg RSA -keysize 3072 -validity 12000 -dname "CN=White Dog Life" 2>/dev/null
fi
"$tools/apksigner" sign --ks "$keystore" --ks-key-alias whitedog \
  --ks-pass env:WDL_KEYSTORE_PASSWORD --out "$out/white-dog-life-$version.apk" "$out/aligned.apk"
rm "$out/unsigned.apk" "$out/aligned.apk" "$out/res.zip"
"$tools/apksigner" verify --min-sdk-version 26 "$out/white-dog-life-$version.apk"
ls -lh "$out/white-dog-life-$version.apk"
