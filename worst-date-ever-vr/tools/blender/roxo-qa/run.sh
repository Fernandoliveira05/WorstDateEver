#!/usr/bin/env bash
# Rebuild Roxo.glb from source and check clips on the EXPORTED file.
#   tools/blender/roxo-qa/run.sh <out_dir> [Clip,Clip] [--no-build] [--all-frames]
# Steps: build-new-characters.py (roxo) -> normalize-characters.mjs Roxo ->
# decode -> clip_metrics.py -> render_tiles.py -> compose_sheets.py.
# Run `node scripts/optimize-assets.mjs ensure <glb>` before committing.
set -euo pipefail
cd "$(dirname "$0")/../../.."
BLENDER=${BLENDER:-blender}
OUT=$1; CLIPS=${2:-}; shift $(( $# >= 2 ? 2 : 1 ))
mkdir -p "$OUT"
if [[ " $* " != *" --no-build "* ]]; then
  "$BLENDER" -b assets/source/characters/roxo.blend --python-exit-code 1 --python tools/build-new-characters.py -- roxo > "$OUT/build.log" 2>&1 || { grep -A30 Traceback "$OUT/build.log"; exit 1; }
  node tools/normalize-characters.mjs Roxo > "$OUT/normalize.log" 2>&1 || { cat "$OUT/normalize.log"; exit 1; }
fi
node tools/blender/roxo-qa/decode-glb.mjs public/assets/bedroom/Characters/Roxo.glb "$OUT/Roxo.dec.glb" > /dev/null
"$BLENDER" -b --factory-startup --python tools/blender/roxo-qa/clip_metrics.py -- "$OUT/Roxo.dec.glb" "$OUT/metrics.json" "$CLIPS" 2>&1 | grep -E '^[A-Z][A-Za-z_]+ +f[0-9]'
ALL=""; [[ " $* " == *" --all-frames "* ]] && ALL="--all-frames"
"$BLENDER" -b --factory-startup --python tools/blender/roxo-qa/render_tiles.py -- "$OUT/Roxo.dec.glb" "$OUT/tiles" "$OUT/framing.json" "$CLIPS" $ALL > "$OUT/render.log" 2>&1 || { tail -30 "$OUT/render.log"; exit 1; }
python3 tools/blender/roxo-qa/compose_sheets.py "$OUT/tiles" "$OUT/framing.json" "$OUT/sheets" > /dev/null
echo "sheets: $OUT/sheets"
