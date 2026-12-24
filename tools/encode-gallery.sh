#!/usr/bin/env bash
# Use the browser frames from “node tools/gallery.mjs STILL.html frames --motion”.
set -euo pipefail
dir="${1:?Pass the gallery frame directory}"
for scene in city mountain forest; do
    test -f "$dir/$scene-frames/0149.png" || {
        printf 'Missing frames for %s\n' "$scene" >&2
        exit 1
    }
done

# The README shows the middle of the city frame. Keep the full viewport in the film.
ffmpeg -nostdin -n -loglevel error -threads 2 -framerate 25 -i "$dir/city-frames/%04d.png" \
    -vf 'crop=1200:480:120:148,scale=900:360:flags=lanczos,format=yuv420p' \
    -an -c:v libwebp_anim -quality 88 -compression_level 5 -loop 0 "$dir/city.webp"

ffmpeg -nostdin -n -loglevel error \
    -threads 2 -framerate 25 -i "$dir/city-frames/%04d.png" \
    -threads 2 -framerate 25 -i "$dir/mountain-frames/%04d.png" \
    -threads 2 -framerate 25 -i "$dir/forest-frames/%04d.png" \
    -filter_complex '[0:v][1:v][2:v]concat=n=3:v=1:a=0,format=yuv420p[out]' \
    -map '[out]' -an -c:v libx264 -crf 15 -threads 4 -movflags +faststart "$dir/STILL.mp4"
