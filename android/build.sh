#!/bin/bash
# Builds the Mushi Code app for Android phones with the Android SDK's own tools.
#
#   android/build.sh [ABI ...]      ABIs: arm64-v8a (default), x86_64
#
# Needs a JDK (17+), Rust with the ABI's `*-linux-android` target, CMake, and
# ANDROID_HOME with platforms;android-34, build-tools;35.0.1 and an NDK (r28+).
# Fetches llama.cpp, which runs the model on the phone, and stable-diffusion.cpp,
# which draws pictures, or takes checkouts of them in LLAMA_CPP_DIR and SD_CPP_DIR.
#
# Signs with MUSHI_ANDROID_KEYSTORE (password in MUSHI_ANDROID_KEYSTORE_PASSWORD,
# alias `mushi`), or else with a throwaway key made in android/build/. Android
# only updates an app signed with the same key: keep yours, and keep it private.
# MUSHI_ANDROID_DEBUGGABLE=1 lets `adb` look inside, for tests only.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
out=$here/build
app=$here/app
min_sdk=26
: "${ANDROID_HOME:?set ANDROID_HOME to the Android SDK}"
tools=$ANDROID_HOME/build-tools/35.0.1
android_jar=$ANDROID_HOME/platforms/android-34/android.jar
ndk=${ANDROID_NDK_HOME:-$(ls -d "$ANDROID_HOME"/ndk/* | sort -V | tail -1)}
clang=$(echo "$ndk"/toolchains/llvm/prebuilt/*/bin)
version=$(sed -n 's/^version = "\(.*\)"/\1/p' "$here/../cli/Cargo.toml" | head -1)
IFS=. read -r major minor patch <<<"$version"
[ $# -gt 0 ] || set -- arm64-v8a

rm -rf "$out/apk" "$out/gen" "$out/classes"
mkdir -p "$out/apk/lib" "$out/gen" "$out/classes"

# The agent, as small as it gets, and the terminal bridge.
targets=()
for abi; do
  case $abi in
    arm64-v8a) triple=aarch64-linux-android ;;
    x86_64) triple=x86_64-linux-android ;;
    *) echo "unknown ABI: $abi" >&2; exit 2 ;;
  esac
  targets+=(--target "$triple")
  cc=$clang/$triple$min_sdk-clang
  upper=$(echo "$triple" | tr 'a-z-' 'A-Z_')
  export "CC_${triple//-/_}=$cc" "CXX_${triple//-/_}=$cc++" "AR_${triple//-/_}=$clang/llvm-ar"
  export "CARGO_TARGET_${upper}_LINKER=$cc"
  mkdir -p "$out/apk/lib/$abi"
  "$cc" -shared -fPIC -O2 -Wall -Wextra -Werror -Wl,--strip-all \
    -o "$out/apk/lib/$abi/libpty.so" "$app/cpp/pty.c"
done
export CARGO_PROFILE_RELEASE_STRIP=symbols CARGO_PROFILE_RELEASE_OPT_LEVEL=s
export CARGO_PROFILE_RELEASE_LTO=thin
cargo build --release --locked --manifest-path "$here/../cli/Cargo.toml" "${targets[@]}"
target_dir=${CARGO_TARGET_DIR:-$here/../cli/target}
for abi; do
  case $abi in arm64-v8a) triple=aarch64-linux-android ;; x86_64) triple=x86_64-linux-android ;; esac
  # Android unpacks, and lets an app run, only files named like libraries.
  cp "$target_dir/$triple/release/mushi" "$out/apk/lib/$abi/libmushi.so"
done

# The server for the model on the phone, built once for every kind of CPU.
llama_commit=5090ef2882aa8c665218b633b840ef48afd186c0
llama=${LLAMA_CPP_DIR:-$out/llama.cpp}
if [ ! -e "$llama/CMakeLists.txt" ]; then
  git init -q "$llama"
  git -C "$llama" fetch -q --depth 1 https://github.com/ggml-org/llama.cpp "$llama_commit"
  git -C "$llama" checkout -q FETCH_HEAD
fi
for abi; do
  cmake -S "$llama" -B "$out/llama-$abi" -Wno-dev \
    -DCMAKE_TOOLCHAIN_FILE="$ndk/build/cmake/android.toolchain.cmake" \
    -DANDROID_ABI="$abi" -DANDROID_PLATFORM=android-$min_sdk -DANDROID_STL=c++_shared \
    -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON -DGGML_BACKEND_DL=ON \
    -DGGML_CPU_ALL_VARIANTS=ON -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DLLAMA_OPENSSL=OFF \
    -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_APP=OFF >/dev/null
  # The server and every library it may load; the CPU ones are not linked in.
  cpu=$(cmake --build "$out/llama-$abi" --target help | grep -oE 'ggml-cpu-[a-z0-9._]+' | sort -u)
  # shellcheck disable=SC2086
  cmake --build "$out/llama-$abi" -j"$(nproc)" --target llama-server $cpu >/dev/null
  find "$out/llama-$abi/bin" -name '*.so' -exec cp {} "$out/apk/lib/$abi/" \;
  cp "$out/llama-$abi/bin/llama-server" "$out/apk/lib/$abi/libllama-server.so"
  case $abi in arm64-v8a) triple=aarch64-linux-android ;; x86_64) triple=x86_64-linux-android ;; esac
  cp "$clang/../sysroot/usr/lib/$triple/libc++_shared.so" "$out/apk/lib/$abi/"
  "$clang/llvm-strip" "$out/apk/lib/$abi"/lib{ggml,llama,mtmd,c++}*.so
done
mkdir -p "$out/apk/assets"
cp "$llama/LICENSE" "$out/apk/assets/LICENSE.llama.cpp"

# The picture model's engine. Its ggml differs from llama.cpp's, so each build
# is one program linked whole, named like a library for Android to unpack it.
# It starts processes in a way Android has from API 28, so it is built for that
# and the app draws only there.
sd_commit=34f31be367596fe8a7435eaf10b8bee5af921777
sd=${SD_CPP_DIR:-$out/stable-diffusion.cpp}
if [ ! -e "$sd/CMakeLists.txt" ]; then
  git init -q "$sd"
  git -C "$sd" remote add origin https://github.com/leejet/stable-diffusion.cpp
  git -C "$sd" fetch -q --depth 1 origin "$sd_commit"
  git -C "$sd" checkout -q FETCH_HEAD
  git -C "$sd" submodule update -q --init --depth 1 ggml
fi

# build_sd ABI NAME [CMAKE_ARG ...]
build_sd() {
  local abi=$1 name=$2
  shift 2
  cmake -S "$sd" -B "$out/$name-$abi" -Wno-dev \
    -DCMAKE_TOOLCHAIN_FILE="$ndk/build/cmake/android.toolchain.cmake" \
    -DANDROID_ABI="$abi" -DANDROID_PLATFORM=android-28 -DANDROID_STL=c++_static \
    -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF \
    -DSD_WEBP=OFF -DSD_WEBM=OFF "$@" >/dev/null
  cmake --build "$out/$name-$abi" -j"$(nproc)" --target sd-cli >/dev/null
  "$clang/llvm-strip" -o "$out/apk/lib/$abi/lib$name.so" "$out/$name-$abi/bin/sd-cli"
}

# The graphics build needs Vulkan's C++ and SPIR-V headers from this machine
# (Ubuntu: libvulkan-dev spirv-headers), and is left out without them.
vulkan=$out/vulkan-include
rm -rf "$vulkan" && mkdir -p "$vulkan"
if [ -e /usr/include/vulkan/vulkan.hpp ] && [ -d /usr/include/spirv ]; then
  cp -r /usr/include/vulkan /usr/include/vk_video /usr/include/spirv "$vulkan/"
else
  echo "warning: no Vulkan headers, so pictures are drawn on the processor only" >&2
fi

for abi; do
  if [ "$abi" != arm64-v8a ]; then
    build_sd "$abi" sd
    continue
  fi
  # Nearly every phone has the dot product instructions; the rest get -v8.
  fast=-DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod+fp16
  build_sd "$abi" sd $fast
  build_sd "$abi" sd-v8
  if [ -e "$vulkan/vulkan/vulkan.hpp" ]; then
    build_sd "$abi" sdgpu $fast -DSD_VULKAN=ON \
      -DVulkan_INCLUDE_DIR="$vulkan" \
      -DVulkan_LIBRARY="$clang/../sysroot/usr/lib/aarch64-linux-android/28/libvulkan.so" \
      -DVulkan_GLSLC_EXECUTABLE="$(echo "$ndk"/shader-tools/*/glslc)" \
      -DSPIRV-Headers_DIR=/usr/share/cmake/SPIRV-Headers
  fi
done
cp "$sd/LICENSE" "$out/apk/assets/LICENSE.stable-diffusion.cpp"

# The screen around it.
"$tools/aapt2" compile --dir "$app/res" -o "$out/res.zip"
"$tools/aapt2" link -o "$out/unsigned.apk" -I "$android_jar" --manifest "$app/AndroidManifest.xml" \
  --java "$out/gen" -A "$app/assets" ${MUSHI_ANDROID_DEBUGGABLE:+--debug-mode} \
  --min-sdk-version $min_sdk --target-sdk-version 34 \
  --version-code $((major * 10000 + minor * 100 + patch)) --version-name "$version" "$out/res.zip"
# Google's APK signing library, for exporting games as apps.
apksig=$tools/lib/apksigner.jar
find "$app/src" "$out/gen" -name '*.java' -print0 |
  xargs -0 javac -nowarn -encoding UTF-8 --release 17 -classpath "$android_jar:$apksig" \
    -d "$out/classes"
unzip -qo "$apksig" 'com/android/apksig/*.class' -d "$out/classes"
find "$out/classes" -name '*.class' -print0 |
  xargs -0 "$tools/d8" --release --min-api $min_sdk --lib "$android_jar" --output "$out/apk"
mkdir -p "$out/apk/assets"

# The app an exported game becomes: the exporter renames, fills and signs it.
rm -rf "$out/player" && mkdir -p "$out/player/classes"
"$tools/aapt2" compile --dir "$here/player/res" -o "$out/player/res.zip"
"$tools/aapt2" link -o "$out/player/player.apk" -I "$android_jar" \
  --manifest "$here/player/AndroidManifest.xml" --min-sdk-version $min_sdk \
  --target-sdk-version 34 --version-code 1 --version-name 1 "$out/player/res.zip"
find "$here/player/src" -name '*.java' -print0 |
  xargs -0 javac -nowarn -encoding UTF-8 --release 17 -classpath "$android_jar" \
    -d "$out/player/classes"
find "$out/player/classes" -name '*.class' -print0 |
  xargs -0 "$tools/d8" --release --min-api $min_sdk --lib "$android_jar" --output "$out/player"
(cd "$out/player" && zip -q player.apk classes.dex)
cp "$out/player/player.apk" "$out/apk/assets/"

cp "$here/../LICENSE" "$here/../NOTICE" "$out/apk/assets/"
(cd "$out/apk" && zip -qr9 "$out/unsigned.apk" classes.dex lib assets)
"$tools/zipalign" -f -p 4 "$out/unsigned.apk" "$out/aligned.apk"

keystore=${MUSHI_ANDROID_KEYSTORE:-$out/throwaway.keystore}
export MUSHI_ANDROID_KEYSTORE_PASSWORD=${MUSHI_ANDROID_KEYSTORE_PASSWORD:-throwaway}
if [ ! -e "$keystore" ]; then
  keytool -genkeypair -keystore "$keystore" -storepass:env MUSHI_ANDROID_KEYSTORE_PASSWORD \
    -alias mushi -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Mushi Code" 2>/dev/null
fi
"$tools/apksigner" sign --ks "$keystore" --ks-key-alias mushi \
  --ks-pass env:MUSHI_ANDROID_KEYSTORE_PASSWORD --out "$out/mushicode-$version.apk" "$out/aligned.apk"
rm "$out/unsigned.apk" "$out/aligned.apk" "$out/res.zip"
ls -lh "$out/mushicode-$version.apk"
