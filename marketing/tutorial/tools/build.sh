#!/bin/bash
# Builds one part of the tutorial from the captured stills + its story file:
#   PART=1 (default): index.html (story.js)    -> out/mesaas-tutorial*.mp4
#   PART=2:           parte2.html (story2.js)  -> out/parte2/mesaas-tutorial-parte2*.mp4
# Per part, in $OUT:
#   <name>.mp4              1080p, music + UI sounds, chapter markers
#   <name>-sem-musica.mp4   same video, UI sounds only
#   trilha.wav              music stem (loudness-matched)
#   capitulos/NN-*.mp4      one clip per chapter
#   capitulos.txt           chapter timestamps (YouTube description format)
# Env: PART (default 1), FPS (default 60), WORKERS (default 8).
set -euo pipefail
cd "$(dirname "$0")/.."
PART="${PART:-1}"
if [ "$PART" = 1 ]; then
  PAGE=index.html W=.work OUT=out NAME=mesaas-tutorial
else
  PAGE="parte$PART.html" W=".work/parte$PART" OUT="out/parte$PART" NAME="mesaas-tutorial-parte$PART"
fi
TITLE="$(sed -n 's:.*<title>\(.*\)</title>.*:\1:p' "$PAGE")"
export W OUT TITLE
FPS="${FPS:-60}"
WORKERS="${WORKERS:-8}"
mkdir -p "$W" "$OUT/capitulos"

node tools/bundle-shots.mjs
node tools/timeline.mjs --page "$PAGE" --cues "$W/cues.json"

# ---- audio: procedural music + UI sounds, then loudness to -16 LUFS / -1.5 dBTP
python3 audio.py "$W/cues.json" "$W/music.wav" "$W/sfx.wav"
ffmpeg -y -v error -i "$W/music.wav" -i "$W/sfx.wav" \
  -filter_complex "[0][1]amix=inputs=2:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11" -ar 48000 "$W/mix.wav"
ffmpeg -y -v error -i "$W/sfx.wav" -af "loudnorm=I=-24:TP=-3:LRA=11" -ar 48000 "$W/sfx-only.wav"
ffmpeg -y -v error -i "$W/music.wav" -af "loudnorm=I=-16:TP=-1.5:LRA=11" -ar 48000 "$OUT/trilha.wav"

# ---- chapter markers (mp4 metadata + a text list) and keyframes at every chapter start
node -e '
const fs = require("fs");
const { W, OUT, TITLE } = process.env;
const { chapters, music } = JSON.parse(fs.readFileSync(`${W}/cues.json`, "utf8"));
const name = (c) => (c.n === 0 ? "Introdução" : c.title);
const list = chapters.map((c, i) => ({ ...c, t1: i + 1 < chapters.length ? chapters[i + 1].t0 : music.duration }));
let meta = `;FFMETADATA1\ntitle=${TITLE}\n`;
for (const c of list) meta += `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${Math.round(c.t0 * 1000)}\nEND=${Math.round(c.t1 * 1000)}\ntitle=${name(c)}\n`;
fs.writeFileSync(`${W}/chapters.ffmeta`, meta);
const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
// YouTube ignores the whole list if any chapter is under 10 s: fold the intro into chapter 1.
const yt = list.filter((c) => c.n > 0).map((c, i) => (i === 0 ? { ...c, t0: 0 } : c));
fs.writeFileSync(`${OUT}/capitulos.txt`, yt.map((c) => `${mmss(c.t0)} ${name(c)}`).join("\n") + "\n");
fs.writeFileSync(`${W}/keyframes.txt`, list.map((c) => c.t0.toFixed(3)).join(","));
fs.writeFileSync(`${W}/chapters.json`, JSON.stringify(list));
'

# ---- video: frames streamed straight into x264
node render.mjs --page "$PAGE" --stream --fps "$FPS" --workers "$WORKERS" |
  ffmpeg -y -v error -f image2pipe -framerate "$FPS" -i pipe:0 \
    -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p -r "$FPS" \
    -force_key_frames "$(cat "$W/keyframes.txt")" "$W/video.mp4"

mux() { # $1 audio, $2 output
  ffmpeg -y -v error -i "$W/video.mp4" -i "$1" -i "$W/chapters.ffmeta" -map 0:v -map 1:a -map_metadata 2 -map_chapters 2 \
    -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart "$2"
}
mux "$W/mix.wav" "$OUT/$NAME.mp4"
mux "$W/sfx-only.wav" "$OUT/$NAME-sem-musica.mp4"

# ---- one clip per chapter (cuts land on the forced keyframes)
rm -f "$OUT"/capitulos/*.mp4
node -e '
const list = JSON.parse(require("fs").readFileSync(`${process.env.W}/chapters.json`, "utf8"));
const slug = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
for (const c of list) if (c.n > 0) console.log([c.t0.toFixed(3), c.t1.toFixed(3), `${String(c.n).padStart(2, "0")}-${slug(c.title)}`].join(" "));
' | while read -r t0 t1 name; do
  ffmpeg -y -v error -ss "$t0" -to "$t1" -i "$OUT/$NAME.mp4" -map 0:v -map 0:a -c copy -map_chapters -1 \
    -movflags +faststart "$OUT/capitulos/$name.mp4" </dev/null
done

ls -la "$OUT" "$OUT/capitulos"
