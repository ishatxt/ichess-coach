# iChess Custom Coach Voice Pack Generator

Optional standalone script to turn a custom coach's `coach.json` lines into crisp, studio-style `.mp3` clips for offline playback inside the extension. **Never loaded by Chrome** — the extension works out of the box using built-in `speechSynthesis` until you generate a voice pack.

## Option 1: Edge Neural TTS (Default, Free, Fast)

```bash
pip install edge-tts
python3 tools/generate_bro_voices.py --backend edge
```

Optional voice override (e.g. Guy):

```bash
python3 tools/generate_bro_voices.py --backend edge --voice en-US-GuyNeural --force
```

## Option 2: Kokoro-82M (100% Offline CPU TTS)

Requires `kokoro`, `soundfile`, and `ffmpeg` on your `PATH`:

```bash
pip install kokoro soundfile
python3 tools/generate_bro_voices.py --backend kokoro --voice am_adam
```

## What It Produces

- `scripts/coach-assets/custom/<coach>/audio/<clip_id>.mp3`
- `scripts/coach-assets/custom/<coach>/audio/index.json` — lightweight manifest read once per session by `scripts/custom-coach-engine.js` so the extension immediately knows which MP3 clips exist with **zero 404 console spam**.

Re-running skips existing MP3 files unless `--force` is passed. Use `--dry-run` to preview the queue.

## Creating Your Own Custom Coach

1. Copy `scripts/coach-assets/custom/bro/` to `scripts/coach-assets/custom/<your_id>/`.
2. Replace `avatar.svg` and edit `coach.json` with your lines (`{san}`, `{piece}`, `{square}`, `{eval}` tokens supported).
3. Register the ID in `scripts/custom-coach-engine.js`:
   ```js
   registerCustomCoach({ id: "<your_id>", name: "My Coach", tag: "Tactical" });
   ```
4. Optionally run `python3 tools/generate_bro_voices.py --coach <your_id>` to generate its MP3 voice pack.
