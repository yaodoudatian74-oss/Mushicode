#!/bin/sh
# Install the latest stable sakana release. Each channel has its own script:
#
#   curl -fsSL https://dl.code.sakana.ai/cli/install.sh | sh
#   curl -fsSL https://dl.code.sakana.ai/cli/install_unstable.sh | sh
#   curl -fsSL https://dl.code.sakana.ai/cli/install_nightly.sh | sh
#
# The others are this file with the channel line below set.
#
# Fetches the release for this machine, checks its checksum, and hands off to
# `sakana install`, which owns the on-disk layout and later updates.
#
# Keep it ASCII: macOS /bin/sh (bash 3.2) in a UTF-8 locale reads a non-ASCII
# byte after `$name` as part of the variable's name.
set -eu

base="${SAKANA_UPDATE_BASE_URL:-https://dl.code.sakana.ai/cli}"
if [ "$#" -gt 0 ]; then
  echo "sakanacode: the install script takes no arguments; each channel has its own:" >&2
  echo "  curl -fsSL https://dl.code.sakana.ai/cli/install.sh | sh" >&2
  echo "  curl -fsSL https://dl.code.sakana.ai/cli/install_unstable.sh | sh" >&2
  echo "  curl -fsSL https://dl.code.sakana.ai/cli/install_nightly.sh | sh" >&2
  exit 2
fi
channel=stable

# Filled in by the release pipeline (SakanaAI/sakana-code-services, release/)
# when it publishes the script. Keep the block empty and exactly as it is.
# --- release pins: begin ---
pinned_version=
pinned_sha256_darwin_aarch64=
pinned_sha256_darwin_x86_64=
pinned_sha256_linux_x86_64=
pinned_sha256_linux_aarch64=
# --- release pins: end ---

case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) echo "sakanacode: no sakana releases for $(uname -s)" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  arm64 | aarch64) arch=aarch64 ;;
  x86_64 | amd64) arch=x86_64 ;;
  *) echo "sakanacode: no sakana releases for $(uname -m)" >&2; exit 1 ;;
esac

# Name every missing tool up front; minimal images lack some of them.
has() { command -v "$1" >/dev/null 2>&1; }
missing=""
has curl || has wget || missing="${missing} curl-or-wget"
has shasum || has sha256sum || missing="${missing} sha256sum-or-shasum"
for tool in tar gzip mktemp; do
  has "$tool" || missing="${missing} ${tool}"
done
if [ -n "$missing" ]; then
  echo "sakanacode: install needs these tools:${missing}" >&2
  exit 1
fi

# fetch URL [FILE]: the body to FILE, or to stdout.
fetch() {
  if has curl; then
    curl -fsSL "$1" -o "${2:--}"
  else
    wget -qO "${2:--}" "$1"
  fi
}

if [ -n "$pinned_version" ]; then
  version="$pinned_version"
  case "$os-$arch" in
    darwin-aarch64) expected="$pinned_sha256_darwin_aarch64" ;;
    darwin-x86_64) expected="$pinned_sha256_darwin_x86_64" ;;
    linux-x86_64) expected="$pinned_sha256_linux_x86_64" ;;
    linux-aarch64) expected="$pinned_sha256_linux_aarch64" ;;
  esac
  if [ -z "$expected" ]; then
    echo "sakanacode: this install script pins no checksum for $os-$arch" >&2
    exit 1
  fi
  checksum="the checksum pinned in this install script"
else
  version="$(fetch "$base/feeds/$channel")"
  case "$version" in
    "" | *[!0-9A-Za-z.+-]*) echo "sakanacode: the release feed named no version" >&2; exit 1 ;;
  esac
fi
url="$base/v1/$os-$arch/$version/sakana.tar.gz"

# Stage beside the install, not in /tmp: hardened hosts mount /tmp noexec,
# and the staged binary runs `install`. Without a home, use the default.
dir="${SAKANA_HOME:-${HOME:+$HOME/.sakana}}"
if [ -n "$dir" ] && mkdir -p "$dir/cli" 2>/dev/null; then
  tmp="$(mktemp -d "$dir/cli/.install.XXXXXX")"
else
  tmp="$(mktemp -d)"
fi
trap 'rm -rf "$tmp"' EXIT
echo "downloading sakana ${version}..."
fetch "$url" "$tmp/sakana.tar.gz"
if [ -z "$pinned_version" ]; then
  expected="$(fetch "$url.sha256")"
  expected="${expected%% *}"
  checksum="$url.sha256"
fi
if has shasum; then
  actual="$(shasum -a 256 "$tmp/sakana.tar.gz" | cut -d ' ' -f 1)"
else
  actual="$(sha256sum "$tmp/sakana.tar.gz" | cut -d ' ' -f 1)"
fi
if [ -z "$actual" ] || [ "$actual" != "$expected" ]; then
  rm -f "$tmp/sakana.tar.gz"
  echo "sakanacode: $url does not match $checksum" >&2
  echo "  expected sha256: $expected" >&2
  echo "  download sha256: $actual" >&2
  echo "sakanacode: the download was removed and nothing was installed" >&2
  exit 1
fi
tar -xzf "$tmp/sakana.tar.gz" -C "$tmp"
"$tmp/sakana" install
