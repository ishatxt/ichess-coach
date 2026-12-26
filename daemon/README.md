# iChess Native Engine Daemon (`ichess-daemon`)

Optional loopback-only Rust daemon that connects **iChess Coach** to a native multi-threaded UCI chess engine (**Stockfish**, **Komodo**, or **Dragon**) over `ws://127.0.0.1:27182`.

Running this daemon gives iChess full CPU threading, native AVX2/NEON SIMD speed, and zero WebAssembly startup overhead. If the daemon is not running or closes mid-game, iChess automatically and silently falls back to the built-in offscreen WASM engines.

## Prerequisites

1. **Rust toolchain** (`rustc` + `cargo`, 1.75+) from [rustup.rs](https://rustup.rs).
2. A **native UCI chess engine binary**, such as:
   - **Stockfish** (`brew install stockfish` / `apt install stockfish` / [stockfishchess.org](https://stockfishchess.org))
   - **Komodo / Dragon**

## Build & Run

```bash
cd daemon
cargo build --release

# Auto-detect stockfish/komodo in PATH:
./target/release/ichess-daemon

# Or specify an explicit engine binary, threads, and hash size:
./target/release/ichess-daemon \
  --port 27182 \
  --engine /usr/local/bin/stockfish \
  --threads 0 \
  --hash 512
```

### CLI Options

| Flag | Default | Description |
|------|---------|-------------|
| `-p, --port <PORT>` | `27182` | Loopback port (always bound strictly to `127.0.0.1`) |
| `-e, --engine <PATH>` | auto-detect | Path to native UCI engine binary |
| `-t, --threads <N>` | `0` (auto) | CPU threads (`0` = all available cores) |
| `--hash <MB>` | `256` | UCI Hash table size in MB (`16–8192`) |
| `--cache-size <N>` | `4096` | Max entries in the Zobrist-keyed LRU cache |
| `--allow-extension-id <ID>` | any valid ID | Optional lock to a single Chrome/Edge extension ID |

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
- `status`, `eval_update`, `best_move`, `batch_result`, `batch_complete`, `pong`, `cache_stats`, `error`

## Tests

```bash
cd daemon
cargo test
```
