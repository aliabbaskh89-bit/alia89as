#!/usr/bin/env bash
# Builds the graded, cropped proxy of the intro video and the music track.
set -e
cd "$(dirname "$0")/.."
ffmpeg -v error -y -i "../المقدمة.mp4" -an \
  -vf "crop=1060:945:800:85,eq=contrast=1.08:saturation=1.18,colorbalance=rs=0.02:gm=0.02:bs=-0.02" \
  -c:v libx264 -crf 16 -preset fast -g 15 -pix_fmt yuv420p public/intro_crop.mp4
echo "public/intro_crop.mp4 ready (music.wav is committed; regenerate with: python3 scripts/music.py src/edl.json raw.wav + loudnorm to -14 LUFS)"
