#!/usr/bin/env bash
# Use the unmodified browser frames recorded by tools/capture.mjs.
set -euo pipefail
dir="$1"
if [ -f "$dir/slider-frames/0139.png" ]; then
    ffmpeg -nostdin -n -loglevel error -threads 2 -framerate 25 -i "$dir/slider-frames/%04d.png" \
        -an -c:v libwebp_anim -lossless 1 -compression_level 5 -loop 0 "$dir/slider.webp"
    if [ ! -d "$dir/skyline-frames" ]; then exit 0; fi
fi
for scene in skyline alpine forest; do
    test -f "$dir/$scene-frames/0209.png" || {
        printf 'Missing frames for %s\n' "$scene" >&2
        exit 1
    }
done

ffmpeg -nostdin -n -loglevel error -threads 2 -framerate 25 -i "$dir/skyline-frames/%04d.png" \
    -vf 'scale=896:476:flags=lanczos,format=yuv420p' \
    -an -c:v libwebp_anim -quality 80 -compression_level 5 -loop 0 "$dir/skyline.webp"

ffmpeg -nostdin -n -loglevel error \
    -threads 2 -framerate 25 -i "$dir/skyline-frames/%04d.png" \
    -threads 2 -framerate 25 -i "$dir/alpine-frames/%04d.png" \
    -threads 2 -framerate 25 -i "$dir/forest-frames/%04d.png" \
    -filter_complex '[0:v][1:v][2:v]concat=n=3:v=1:a=0,format=yuv420p[out]' \
    -map '[out]' -an -c:v libx264 -crf 16 -threads 4 -movflags +faststart "$dir/GlassomUI.mp4"
