#!/bin/bash
# Делает из cards.html три картинки и ролик для начала видео. Нужны Google Chrome и ffmpeg.
#   bash video/render.sh
set -euo pipefail
cd "$(dirname "$0")"

CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
TMP=$(mktemp -d)
trap 'rm -r "$TMP"' EXIT

shot() { # карточка, файл
  "$CHROME" --headless=new --user-data-dir="$TMP/profile-$1" --no-first-run --hide-scrollbars --allow-file-access-from-files \
    --window-size=1920,1080 --force-device-scale-factor=1 --screenshot="$2" "file://$PWD/cards.html#$1" 2>"$TMP/$1.log" ||
    { cat "$TMP/$1.log" >&2; return 1; }
  [ -s "$2" ] || { echo "нет картинки: $1" >&2; return 1; }
}

HOOK=(hook-0 hook-0-off hook-1 hook-2 hook-3 hook-4 hook-5 hook-5-off hook-name)
jobs=()
for card in "${HOOK[@]}"; do shot "$card" "$TMP/$card.png" & jobs+=($!); done
shot problem "$PWD/2-problem.png" & jobs+=($!)
shot results "$PWD/3-results.png" & jobs+=($!)
shot end "$PWD/4-end.png" & jobs+=($!)
for job in "${jobs[@]}"; do wait "$job"; done

# Секунды подобраны под голос: цифры идут на словах «they still need six digits», название — на «Sixth Digit is built…»
frame() { printf "file '%s'\nduration %s\n" "$TMP/$1.png" "$2"; }
{
  for _ in 1 2 3 4; do frame hook-0 0.6; frame hook-0-off 0.5; done
  for n in 1 2 3 4; do frame "hook-$n" 0.6; done
  for _ in 1 2; do frame hook-5 0.6; frame hook-5-off 0.5; done
  frame hook-5 0.6
  echo "file '$TMP/hook-5.png'"
} > "$TMP/code.txt"
CODE_SECONDS=9.4
TOTAL_SECONDS=15
FADE_SECONDS=0.5
# Без пересчёта цвета синий и красный в ролике не совпадут с карточками
COLOR="scale=out_color_matrix=bt709:out_range=tv"

ffmpeg -y -loglevel error -f concat -safe 0 -i "$TMP/code.txt" -loop 1 -framerate 30 -t "$TOTAL_SECONDS" -i "$TMP/hook-name.png" \
  -filter_complex "[0:v]fps=30,$COLOR,format=yuv420p,trim=duration=$CODE_SECONDS,setpts=PTS-STARTPTS,settb=1/30[a];[1:v]fps=30,$COLOR,format=yuv420p,settb=1/30[b];\
[a][b]xfade=transition=fade:duration=$FADE_SECONDS:offset=$(echo "$CODE_SECONDS - $FADE_SECONDS" | bc),trim=duration=$TOTAL_SECONDS,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709[v]" \
  -map "[v]" -c:v libx264 -crf 16 -preset medium -movflags +faststart 1-hook.mp4
ls -l 1-hook.mp4 2-problem.png 3-results.png 4-end.png
