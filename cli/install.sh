#!/bin/sh
# Build Mushi Code from source and put `mushi` on this machine.
#
#   sh cli/install.sh          from a checkout
#
# Keep it ASCII: macOS /bin/sh (bash 3.2) misreads non-ASCII after `$name`.
set -eu

if ! command -v cargo >/dev/null 2>&1; then
  echo "mushi: building needs Rust; install it from https://rustup.rs" >&2
  exit 1
fi

dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
cargo install --path "$dir" --locked --force "$@"
echo "next: mushi login"
