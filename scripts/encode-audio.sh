#!/usr/bin/env bash
# Encode selected raw WAV clips to AAC (.m4a) for web playback.
# Speech stays 24 kHz mono at 64 kbps; stereo files stay 44.1 kHz at 160 kbps.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/raw_audio"
DEST="$ROOT/assets/audio"

if ! command -v ffmpeg >/dev/null; then
  echo "ffmpeg is required" >&2
  exit 1
fi

AAC_CODEC="aac"

encode_one() {
  local src="$1"
  local rel="${src#"$SRC"/}"
  local dest="$DEST/${rel%.wav}.m4a"
  local channels bitrate

  mkdir -p "$(dirname "$dest")"

  channels="$(ffprobe -v error -select_streams a:0 -show_entries stream=channels -of csv=p=0 "$src")"
  if [[ "$channels" -ge 2 ]]; then
    bitrate="160k"
  else
    bitrate="64k"
  fi

  echo "encode $rel -> ${rel%.wav}.m4a (${channels}ch, ${bitrate})"
  ffmpeg -hide_banner -loglevel error -y -i "$src" \
    -c:a "$AAC_CODEC" -b:a "$bitrate" \
    -movflags +faststart \
    "$dest"
}

SOURCES=(
  "$SRC/caller-end"
  "$SRC/caller-start"
  "$SRC/empty"
  "$SRC/intros"
  "$SRC/plant_names"
  "$SRC/plant-list-start"
  "$SRC/random"
  "$SRC/outro-full.wav"
  "$SRC/plant-list-end.wav"
  "$SRC/pretend-caller.wav"
)

for source in "${SOURCES[@]}"; do
  if [[ -d "$source" ]]; then
    while IFS= read -r -d '' wav; do
      encode_one "$wav"
    done < <(find "$source" -type f -name '*.wav' -print0 | sort -z)
  elif [[ -f "$source" ]]; then
    encode_one "$source"
  else
    echo "missing source: $source" >&2
    exit 1
  fi
done

echo "done: $(find "$DEST" -type f -name '*.m4a' | wc -l | tr -d ' ') files in assets/audio"
