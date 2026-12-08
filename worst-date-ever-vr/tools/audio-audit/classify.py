"""Labels audio files with audio-intelligence-mcp (PANNs CNN14, AudioSet).

Talks to the MCP server over stdio exactly like an agent would, and calls
`detect_audio_events` + `extract_audio_features` for each file.

Usage: python classify.py <out.json> <file-or-dir> [...]
Env:   AUDIO_MCP_CMD (default: audio-mcp next to this interpreter)
"""
import asyncio, json, os, sys
from pathlib import Path
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

EXT = {".ogg", ".wav", ".mp3", ".flac", ".m4a", ".webm", ".opus"}

def files(args):
    for a in args:
        p = Path(a)
        if p.is_dir():
            yield from sorted(x for x in p.rglob("*") if x.suffix.lower() in EXT)
        elif p.suffix.lower() in EXT:
            yield p

async def main():
    out = Path(sys.argv[1])
    targets = list(files(sys.argv[2:]))
    done = json.loads(out.read_text()) if out.exists() else {}
    roots = sorted({str(t.resolve().parents[len(t.resolve().parents) - 3]) for t in targets} | {str(Path.home())})
    cmd = os.environ.get("AUDIO_MCP_CMD", str(Path(sys.executable).with_name("audio-mcp")))
    env = {**os.environ, "AUDIO_MCP_ALLOWED_ROOTS": json.dumps(roots), "AUDIO_MCP_RETENTION": "none"}
    params = StdioServerParameters(command=cmd, args=[], env=env)
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            for i, path in enumerate(targets):
                key = str(path.resolve())
                if key in done and "events" in done[key]:
                    continue
                src = {"type": "file_path", "path": key}
                row = {}
                for tool, args in (("detect_audio_events", {"source": src, "min_confidence": 0.04}),
                                   ("extract_audio_features", {"source": src})):
                    res = await session.call_tool(tool, args)
                    text = "".join(c.text for c in res.content if getattr(c, "type", "") == "text")
                    try:
                        body = json.loads(text)
                    except json.JSONDecodeError:
                        body = {"status": "error", "raw": text[:400]}
                    if tool == "detect_audio_events":
                        evs = (body.get("result") or {}).get("events", [])
                        agg = {}
                        for e in evs:
                            d = e["end"] - e["start"]
                            a = agg.setdefault(e["label"], {"label": e["label"], "max": 0, "seconds": 0})
                            a["max"] = max(a["max"], e["confidence"]); a["seconds"] = round(a["seconds"] + d, 2)
                        row["events"] = sorted(agg.values(), key=lambda a: -a["max"] * (1 + a["seconds"]))[:8]
                        row["status"] = body.get("status")
                        if body.get("status") == "error": row["error"] = body.get("error") or body.get("errors")
                    else:
                        r = body.get("result") or {}
                        f = r.get("features", {}); meta = r.get("metadata", {})
                        row["features"] = {"duration": meta.get("duration_seconds"), "channels": meta.get("channels"), "sizeBytes": meta.get("size_bytes"),
                                           **{k: f.get(k) for k in ("rms_dbfs", "active_rms_dbfs", "peak_amplitude", "clipping_ratio", "silence_ratio", "spectral_centroid_hz", "spectral_flatness", "onset_rate_per_s", "snr_db_estimate")}}
                done[key] = row
                if i % 10 == 0:
                    out.write_text(json.dumps(done, indent=1))
                    print(f"{i+1}/{len(targets)} {path.name}: {[e['label'] for e in row.get('events', [])[:3]]}", flush=True)
    out.write_text(json.dumps(done, indent=1))
    print("done", len(done))

asyncio.run(main())
