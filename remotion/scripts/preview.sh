#!/usr/bin/env bash
# usage: scripts/preview.sh outdir scale frame...
cd "$(dirname "$0")/.." && out=$1 scale=$2 && shift 2 && mkdir -p "$out"
npx remotion bundle --out-dir=/tmp/ali-bundle >/dev/null 2>&1 || true
for fr in "$@"; do
  npx remotion still AliReel "$out/f$(printf %03d $fr).jpg" --frame=$fr --scale=$scale --image-format=jpeg \
    --browser-executable=/opt/pw-browsers/chromium 2>&1 | grep -iE "error" | head -3
done
