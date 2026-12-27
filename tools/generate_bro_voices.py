#!/usr/bin/env python3
"""
Optional one-command voice pack generator for iChess Custom Coaches.

Reads scripts/coach-assets/custom/<coach>/coach.json, converts lines to natural
spoken text (preferring `tts_text`, with safe fallback replacing {tokens}), and
writes MP3 clips into scripts/coach-assets/custom/<coach>/audio/<clip>.mp3 plus
an audio/index.json manifest so the extension loads clips with zero 404 spam.

Backends:
  --backend edge    (default) Free Microsoft Edge neural TTS via `edge-tts`
  --backend kokoro  Offline CPU neural TTS via `kokoro` (Kokoro-82M) -> MP3

This script is strictly offline/developer tooling — never loaded by Chrome.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

TOKEN_FALLBACKS = {
    "{san}": "that move",
    "{piece}": "piece",
    "{square}": "that square",
    "{eval}": "advantage",
}

MOOD_EDGE_PROSODY = {
    "hype": {"rate": "+16%", "pitch": "+5Hz"},
    "proud": {"rate": "+10%", "pitch": "+2Hz"},
    "shocked": {"rate": "+14%", "pitch": "+4Hz"},
    "roast": {"rate": "+6%", "pitch": "-3Hz"},
    "chill": {"rate": "+4%", "pitch": "+0Hz"},
}

MOOD_KOKORO_SPEED = {
    "hype": 1.15,
    "proud": 1.09,
    "shocked": 1.13,
    "roast": 1.05,
    "chill": 1.02,
}


def sanitize_spoken_text(line: dict) -> str:
    raw = str(line.get("tts_text") or line.get("text") or "").strip()
    for token, replacement in TOKEN_FALLBACKS.items():
        raw = raw.replace(token, replacement)
    raw = re.sub(r"\{[a-zA-Z0-9_]+\}", "", raw)
    raw = re.sub(r"\s+", " ", raw).strip()
    return raw


def write_audio_manifest(audio_dir: Path) -> int:
    files = sorted(p.name for p in audio_dir.glob("*.mp3") if p.is_file() and p.stat().st_size > 0)
    manifest_path = audio_dir / "index.json"
    manifest_path.write_text(
        json.dumps({"files": files, "count": len(files)}, indent=2) + "\n",
        encoding="utf-8",
    )
    return len(files)


def collect_jobs(coach_data: dict, audio_dir: Path, force: bool) -> list[dict]:
    jobs: list[dict] = []
    tags = coach_data.get("tags", {})
    for tag_name, tag_meta in tags.items():
        mood = str(tag_meta.get("mood") or "chill")
        for line in tag_meta.get("lines", []):
            filename = str(line.get("audio") or f"{line.get('id', 'clip')}.mp3")
            out_path = audio_dir / filename
            if out_path.exists() and out_path.stat().st_size > 0 and not force:
                continue
            text = sanitize_spoken_text(line)
            if not text:
                continue
            jobs.append(
                {
                    "tag": tag_name,
                    "id": line.get("id", filename),
                    "mood": mood,
                    "text": text,
                    "out_path": out_path,
                }
            )
    return jobs


async def generate_edge(jobs: list[dict], voice: str) -> None:
    try:
        import edge_tts  # type: ignore
    except ImportError:
        print(
            "Error: `edge-tts` is not installed.\n"
            "Install it with:\n"
            "  pip install edge-tts\n",
            file=sys.stderr,
        )
        sys.exit(1)

    total = len(jobs)
    for idx, job in enumerate(jobs, start=1):
        prosody = MOOD_EDGE_PROSODY.get(job["mood"], MOOD_EDGE_PROSODY["chill"])
        print(f"[{idx}/{total}] edge-tts ({job['mood']}) -> {job['out_path'].name}")
        communicate = edge_tts.Communicate(
            text=job["text"],
            voice=voice,
            rate=prosody["rate"],
            pitch=prosody["pitch"],
        )
        await communicate.save(str(job["out_path"]))


def generate_kokoro(jobs: list[dict], voice: str) -> None:
    try:
        from kokoro import KPipeline  # type: ignore
        import soundfile as sf  # type: ignore
    except ImportError:
        print(
            "Error: `kokoro` or `soundfile` is not installed.\n"
            "Install them with:\n"
            "  pip install kokoro soundfile\n"
            "And ensure `ffmpeg` is installed for WAV -> MP3 encoding.\n",
            file=sys.stderr,
        )
        sys.exit(1)

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        print(
            "Error: `ffmpeg` was not found on PATH (required to encode MP3 from Kokoro WAV).\n",
            file=sys.stderr,
        )
        sys.exit(1)

    pipeline = KPipeline(lang_code="a")
    total = len(jobs)
    with tempfile.TemporaryDirectory(prefix="ichess_kokoro_") as tmp:
        tmp_dir = Path(tmp)
        for idx, job in enumerate(jobs, start=1):
            speed = MOOD_KOKORO_SPEED.get(job["mood"], 1.05)
            print(f"[{idx}/{total}] kokoro ({job['mood']}) -> {job['out_path'].name}")
            wav_path = tmp_dir / f"{job['id']}.wav"
            chunks = []
            for _, _, audio in pipeline(job["text"], voice=voice, speed=speed):
                chunks.append(audio)
            if not chunks:
                print(f"  Warning: no audio generated for {job['id']}, skipping.")
                continue
            import numpy as np  # type: ignore

            combined = np.concatenate(chunks)
            sf.write(str(wav_path), combined, 24000)
            subprocess.run(
                [
                    ffmpeg,
                    "-y",
                    "-loglevel",
                    "error",
                    "-i",
                    str(wav_path),
                    "-codec:a",
                    "libmp3lame",
                    "-b:a",
                    "96k",
                    str(job["out_path"]),
                ],
                check=True,
            )


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Generate static MP3 voice packs for iChess custom coaches."
    )
    parser.add_argument(
        "--coach",
        default="bro",
        help="Custom coach folder ID inside scripts/coach-assets/custom/ (default: bro)",
    )
    parser.add_argument(
        "--backend",
        choices=("edge", "kokoro"),
        default="edge",
        help="TTS backend to use (default: edge)",
    )
    parser.add_argument(
        "--voice",
        default="",
        help="Override voice ID (edge default: en-US-AndrewMultilingualNeural, kokoro default: am_adam)",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Regenerate MP3 files even if they already exist",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print how many clips would be generated without invoking TTS",
    )
    args = parser.parse_args()

    coach_id = re.sub(r"[^a-zA-Z0-9_-]", "", args.coach.lower())
    coach_dir = ROOT / "scripts" / "coach-assets" / "custom" / coach_id
    coach_json = coach_dir / "coach.json"
    audio_dir = coach_dir / "audio"

    if not coach_json.is_file():
        print(f"Error: coach manifest not found at {coach_json}", file=sys.stderr)
        return 1

    coach_data = json.loads(coach_json.read_text(encoding="utf-8"))
    audio_dir.mkdir(parents=True, exist_ok=True)
    jobs = collect_jobs(coach_data, audio_dir, force=args.force)

    if args.dry_run:
        print(f"Dry run: {len(jobs)} clips queued for coach '{coach_id}' ({args.backend}).")
        return 0

    if not jobs:
        count = write_audio_manifest(audio_dir)
        print(f"All clips already exist ({count} MP3 files indexed in {audio_dir / 'index.json'}).")
        return 0

    default_voice = (
        coach_data.get("voice", {}).get("preferredVoice") or "en-US-AndrewMultilingualNeural"
        if args.backend == "edge"
        else "am_adam"
    )
    voice = args.voice.strip() or default_voice

    if args.backend == "edge":
        asyncio.run(generate_edge(jobs, voice))
    else:
        generate_kokoro(jobs, voice)

    count = write_audio_manifest(audio_dir)
    print(f"Done! Generated {len(jobs)} clip(s). Total indexed: {count} MP3 files.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
