#!/usr/bin/env bash
# The three example pages are recorded in tools/record.mjs. Labels sit outside the app.
set -euo pipefail
cd "${1:?Pass the record.mjs output directory}"
# Require every frame before creating any public file.
check_frames() {
  local scene="$1" frames="$2" i
  for (( i=0; i<frames; ++i ));do
    printf -v name '%s-frames/%04d.jpg' "$scene" "$i"
    [[ -s "$name" ]] || { echo "Missing $name" >&2; exit 1; }
  done
}
for n in pane pill disk;do check_frames "$n" 300;done
for n in prism dew;do check_frames "$n" 250;done
check_frames catalog 312
run=(ffmpeg -hide_banner -loglevel error -nostdin -n -filter_threads 2 -filter_complex_threads 3)
input=(-threads 2 -framerate 25)
film=(-an -c:v libx264 -threads 4 -pix_fmt yuv420p -crf 15 -movflags +faststart)
loop=(-an -c:v libwebp_anim -quality 84 -compression_level 5 -loop 0)
"${run[@]}" "${input[@]}" -loop 1 -i styles-frame.png \
  "${input[@]}" -i prism-frames/%04d.jpg "${input[@]}" -i dew-frames/%04d.jpg \
  -filter_complex '[0:v][1:v]overlay=28:106:shortest=1[a];[a][2:v]overlay=656:106:shortest=1[out]' \
  -map '[out]' -frames:v 250 "${film[@]}" GlassomUI-Styles.mp4
"${run[@]}" "${input[@]}" -loop 1 -t 6 -i split-on.png "${input[@]}" -loop 1 -t 6 -i split-off.png \
  "${input[@]}" -i pane-frames/%04d.jpg "${input[@]}" -i pill-frames/%04d.jpg "${input[@]}" -i disk-frames/%04d.jpg \
  -filter_complex '[0:v][1:v]concat=n=2:v=1:a=0[h];[2:v]scale=600:570:flags=lanczos[p];[3:v]scale=600:570:flags=lanczos[q];[4:v]scale=600:570:flags=lanczos[r];[h][p]overlay=30:96:shortest=1[l];[l][q]overlay=660:96:shortest=1[m];[m][r]overlay=1290:96:shortest=1[out]' \
  -map '[out]' -frames:v 300 "${film[@]}" GlassomUI-Prism.mp4
"${run[@]}" "${input[@]}" -i catalog-frames/%04d.jpg "${film[@]}" GlassomUI-Catalog.mp4
# The README crops are the original controls and their labels, sampled at 25 fps.
"${run[@]}" -threads 2 -i GlassomUI-Styles.mp4 -t 5 \
  -filter_complex '[0:v]split=2[a][b];[a]crop=1284:106:0:0[top];[b]crop=1284:384:0:370[body];[top][body]vstack,scale=900:-2:flags=lanczos,format=yuv420p[out]' \
  -map '[out]' "${loop[@]}" prism-dew.webp
"${run[@]}" -threads 2 -i GlassomUI-Prism.mp4 -t 6 -vf 'scale=960:-2:flags=lanczos,format=yuv420p' "${loop[@]}" shapes.webp
for name in styles sheet-before-after; do
  "${run[@]}" -i "$name.png" -frames:v 1 -c:v libwebp -quality 94 -compression_level 6 "$name.webp"
done
