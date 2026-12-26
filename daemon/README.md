# iChess Native Engine Daemon (`ichess-daemon`)

Optional loopback-only Rust daemon that connects **iChess Coach** to a native multi-threaded UCI chess engine (**Stockfish**, **Komodo**, or **Dragon**) over `ws://127.0.0.1:27182`.

Running this daemon gives iChess full CPU threading, native AVX2/NEON SIMD speed, and zero WebAssembly startup overhead. If the daemon is not running or closes mid-game, iChess automatically and silently falls back to the built-in offscreen WASM engines.

## Prerequisites

1. **Rust toolchain** (`rustc` + `cargo`, 1.75+) from [rustup.rs](https://rustup.rs).
2. A **native UCI chess engine binary**, such as:
   - **Stockfish** (`brew install stockfish` / `apt install stockfish` / [stockfishchess.org](https://stockfishchess.org))
   - **Komodo / Dragon**

## Build & Run

### Linux / macOS

```bash
cd daemon
cargo build --release

# Auto-detect stockfish/komodo in PATH or ./engines/:
./target/release/ichess-daemon

# Or specify an explicit engine binary, threads, and hash size:
./target/release/ichess-daemon \
  --port 27182 \
  --engine /usr/local/bin/stockfish \
  --threads 0 \
  --hash 512
```

### Windows (PowerShell)

```powershell
cd daemon
cargo build --release

# Auto-detect stockfish.exe / komodo.exe in PATH or .\engines\:
.\target\release\ichess-daemon.exe

# Or pass an explicit engine path:
.\target\release\ichess-daemon.exe `
  --port 27182 `
  --engine C:\Engines\stockfish.exe `
  --threads 0 `
  --hash 512
```

### Auto-Discovery Order

If `--engine` is omitted, `ichess-daemon` searches for `stockfish`, `stockfish.exe`, `komodo`, `komodo.exe`, `komodo-dragon`, `dragon`, `dragon.exe`, and `komodo-14` in:

1. Your system `PATH`
2. `./engines/` relative to the working directory
3. `./` (current directory)

If no engine is found, the daemon prints clear instructions and exits cleanly.

### CLI Options

| Flag | Default | Description |
|------|---------|-------------|
| `-p, --port <PORT>` | `27182` | Loopback port (always bound strictly to `127.0.0.1`) |
| `-e, --engine <PATH>` | auto-detect | Path to native UCI engine binary |
| `-t, --threads <N>` | `0` (auto) | CPU threads (`0` = `num_cpus - 1`, min `1`) |
| `--hash <MB>` | `256` | UCI Hash table size in MB (`16–8192`) |
| `--cache-size <N>` | `10000` | Max entries in the Zobrist-keyed LRU cache |
| `--allow-extension-id <ID>` | any valid ID | Optional lock to a single Chrome/Edge extension ID |

## Performance & Reliability

- **Zobrist LRU fast-path:** Repeated FEN positions return in `< 1 ms` without waking the engine.
- **Forced single-move skip:** Positions with only one legal move (via `shakmaty`) return immediately with `is_forced: true`.
- **Throttled live streaming:** `eval_update` frames are throttled (~65 ms or depth increment) to keep the UI smooth.
- **Auto-restart:** If the UCI child process crashes unexpectedly, the daemon transparently respawns it up to 3 times.
- **Parallel PGN batch pool:** `batch_analyze` spawns 2–4 native engine workers dividing available threads and sharing the Zobrist cache, with mid-batch cancellation.

## Security Model

- **Loopback-only binding:** Strictly binds `127.0.0.1:<port>` (never `0.0.0.0`).
- **Strict Origin verification:** Rejects any WebSocket upgrade request whose `Origin` header is missing or does not start with `chrome-extension://<32-char-id>` (HTTP `403 Forbidden`).
- **Input hardening:** Validates FEN strings with `shakmaty`, caps message/batch/depth/thread/hash sizes, strips control characters before forwarding options to UCI stdin, and spawns the engine directly without a shell.

## WebSocket JSON Protocol

Client -> Daemon:
- `{"type":"analyze","request_id":1,"fen":"...","depth":16,"multipv":3}`
- `{"type":"stop","request_id":1}`
- `{"type":"batch_analyze","request_id":2,"positions":[{"ply":0,"fen":"..."}],"depth":12,"skip_book":true}`
- `{"type":"configure","threads":0,"hash_mb":256}`
- `{"type":"ping"}`
- `{"type":"cache_stats"}` / `{"type":"cache_clear"}`

Daemon -> Client:
- `status`, `eval_update`, `best_move` (`is_forced`), `batch_result` (`is_forced`), `batch_complete`, `pong`, `cache_stats`, `error`

## Tests

```bash
cd daemon
cargo test
```
