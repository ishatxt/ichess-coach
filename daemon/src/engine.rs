use std::collections::{BTreeMap, VecDeque};
use std::env;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{anyhow, bail, Context, Result};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::{mpsc, watch, Mutex};
use tokio::time::timeout;
use tracing::{debug, info, warn};

use crate::cache::{CachedAnalysis, ZobristCache};
use crate::protocol::{
    format_eval_white, sanitize_uci_value, AnalyzedMove, BatchPosition, ServerMessage,
    MAX_BATCH_POSITIONS, MAX_DEPTH, MAX_HASH_MB, MAX_MULTIPV, MAX_THREADS,
};

const UCI_HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);
const STOP_DRAIN_TIMEOUT: Duration = Duration::from_secs(2);
const EVAL_UPDATE_THROTTLE: Duration = Duration::from_millis(65);
const MAX_RESTART_ATTEMPTS: u32 = 3;
const DEFAULT_DEPTH: u32 = 16;
const DEFAULT_MULTIPV: u8 = 3;

#[derive(Debug, Default, Clone)]
pub struct SupportedOptions {
    pub threads: bool,
    pub hash: bool,
    pub multipv: bool,
    pub limit_strength: bool,
    pub elo: bool,
    pub personality: bool,
}

#[derive(Debug, Clone)]
pub struct EngineSettings {
    pub engine_path: PathBuf,
    pub threads: u32,
    pub hash_mb: u32,
    pub multipv: u8,
    pub elo: u32,
    pub personality: String,
}

#[derive(Debug, Clone)]
pub struct EngineInfoSnapshot {
    pub engine_name: String,
    pub engine_path: String,
    pub ready: bool,
    pub threads: u32,
    pub hash_mb: u32,
}

/// Commands processed sequentially by the dedicated engine actor task.
pub enum EngineCommand {
    Analyze {
        conn_id: u64,
        seq: u64,
        request_id: u64,
        fen: String,
        depth: u32,
        multipv: u8,
        movetime_ms: Option<u64>,
        elo: Option<u32>,
        personality: Option<String>,
        side: Option<String>,
        reply_tx: mpsc::Sender<ServerMessage>,
    },
    BatchAnalyze {
        conn_id: u64,
        seq: u64,
        request_id: u64,
        positions: Vec<BatchPosition>,
        depth: u32,
        multipv: u8,
        movetime_ms: Option<u64>,
        skip_book: bool,
        reply_tx: mpsc::Sender<ServerMessage>,
    },
    Configure {
        threads: Option<u32>,
        hash_mb: Option<u32>,
        multipv: Option<u8>,
        elo: Option<u32>,
        personality: Option<String>,
    },
    Shutdown,
}

/// Thread-safe handle shared across all WebSocket client connections.
#[derive(Clone)]
pub struct EngineHandle {
    cmd_tx: mpsc::Sender<EngineCommand>,
    cancel_tx: watch::Sender<u64>,
    latest_seq: Arc<AtomicU64>,
    active_conn_id: Arc<AtomicU64>,
    active_request_id: Arc<AtomicU64>,
    busy: Arc<AtomicBool>,
    info: Arc<Mutex<EngineInfoSnapshot>>,
    cache: ZobristCache,
    started_at: Instant,
}

impl EngineHandle {
    pub async fn spawn(settings: EngineSettings, cache: ZobristCache) -> Result<Self> {
        let restart_settings = settings.clone();
        let restart_cache = cache.clone();
        let mut runner = UciRunner::start(settings, cache.clone()).await?;
        let snapshot = runner.info_snapshot();

        let (cmd_tx, mut cmd_rx) = mpsc::channel::<EngineCommand>(64);
        let (cancel_tx, cancel_rx) = watch::channel(0u64);
        let latest_seq = Arc::new(AtomicU64::new(0));
        let active_conn_id = Arc::new(AtomicU64::new(0));
        let active_request_id = Arc::new(AtomicU64::new(0));
        let busy = Arc::new(AtomicBool::new(false));
        let info = Arc::new(Mutex::new(snapshot));

        let actor_latest_seq = latest_seq.clone();
        let actor_conn = active_conn_id.clone();
        let actor_req = active_request_id.clone();
        let actor_busy = busy.clone();
        let actor_info = info.clone();

        tokio::spawn(async move {
            let mut rx_cancel = cancel_rx;
            while let Some(cmd) = cmd_rx.recv().await {
                match cmd {
                    EngineCommand::Configure {
                        threads,
                        hash_mb,
                        multipv,
                        elo,
                        personality,
                    } => {
                        if let Err(err) = runner
                            .apply_config(threads, hash_mb, multipv, elo, personality)
                            .await
                        {
                            warn!("Failed to apply UCI configuration: {err}");
                            if is_engine_crash_error(&err) {
                                if let Some(restarted) =
                                    restart_runner(&restart_settings, &restart_cache, &actor_info)
                                        .await
                                {
                                    runner = restarted;
                                }
                            }
                        } else {
                            *actor_info.lock().await = runner.info_snapshot();
                        }
                    }
                    EngineCommand::Analyze {
                        conn_id,
                        seq,
                        request_id,
                        fen,
                        depth,
                        multipv,
                        movetime_ms,
                        elo,
                        personality,
                        side,
                        reply_tx,
                    } => {
                        if seq != actor_latest_seq.load(Ordering::SeqCst) {
                            continue;
                        }
                        actor_conn.store(conn_id, Ordering::SeqCst);
                        actor_req.store(request_id, Ordering::SeqCst);
                        actor_busy.store(true, Ordering::SeqCst);

                        let res = runner
                            .run_analyze(
                                request_id,
                                &fen,
                                depth,
                                multipv,
                                movetime_ms,
                                elo,
                                personality.as_deref(),
                                side.as_deref(),
                                &mut rx_cancel,
                                &reply_tx,
                            )
                            .await;

                        actor_busy.store(false, Ordering::SeqCst);
                        actor_conn.store(0, Ordering::SeqCst);
                        actor_req.store(0, Ordering::SeqCst);

                        if let Err(err) = res {
                            warn!("Engine analyze error (req {request_id}): {err}");
                            let _ = reply_tx
                                .send(ServerMessage::error(
                                    Some(request_id),
                                    "engine_error",
                                    err.to_string(),
                                ))
                                .await;
                            if is_engine_crash_error(&err) {
                                if let Some(restarted) =
                                    restart_runner(&restart_settings, &restart_cache, &actor_info)
                                        .await
                                {
                                    runner = restarted;
                                }
                            }
                        }
                    }
                    EngineCommand::BatchAnalyze {
                        conn_id,
                        seq,
                        request_id,
                        positions,
                        depth,
                        multipv,
                        movetime_ms,
                        skip_book,
                        reply_tx,
                    } => {
                        if seq != actor_latest_seq.load(Ordering::SeqCst) {
                            continue;
                        }
                        actor_conn.store(conn_id, Ordering::SeqCst);
                        actor_req.store(request_id, Ordering::SeqCst);
                        actor_busy.store(true, Ordering::SeqCst);

                        let res = runner
                            .run_batch(
                                request_id,
                                positions,
                                depth,
                                multipv,
                                movetime_ms,
                                skip_book,
                                &mut rx_cancel,
                                &reply_tx,
                            )
                            .await;

                        actor_busy.store(false, Ordering::SeqCst);
                        actor_conn.store(0, Ordering::SeqCst);
                        actor_req.store(0, Ordering::SeqCst);

                        if let Err(err) = res {
                            warn!("Engine batch error (req {request_id}): {err}");
                            let _ = reply_tx
                                .send(ServerMessage::error(
                                    Some(request_id),
                                    "batch_error",
                                    err.to_string(),
                                ))
                                .await;
                            if is_engine_crash_error(&err) {
                                if let Some(restarted) =
                                    restart_runner(&restart_settings, &restart_cache, &actor_info)
                                        .await
                                {
                                    runner = restarted;
                                }
                            }
                        }
                    }
                    EngineCommand::Shutdown => {
                        info!("Shutting down UCI engine child process...");
                        runner.shutdown().await;
                        break;
                    }
                }
            }
        });

        Ok(Self {
            cmd_tx,
            cancel_tx,
            latest_seq,
            active_conn_id,
            active_request_id,
            busy,
            info,
            cache,
            started_at: Instant::now(),
        })
    }

    pub fn cache(&self) -> &ZobristCache {
        &self.cache
    }

    pub fn uptime_ms(&self) -> u64 {
        self.started_at.elapsed().as_millis() as u64
    }

    pub fn is_busy(&self) -> bool {
        self.busy.load(Ordering::SeqCst)
    }

    pub async fn status_message(&self, bind: String) -> ServerMessage {
        let info = self.info.lock().await.clone();
        ServerMessage::Status {
            engine_name: info.engine_name,
            engine_path: info.engine_path,
            ready: info.ready,
            threads: info.threads,
            hash_mb: info.hash_mb,
            version: env!("CARGO_PKG_VERSION").to_string(),
            bind,
            busy: self.is_busy(),
            cache: self.cache.stats(),
        }
    }

    /// Immediately cancel the active search (optionally matching a specific `request_id`).
    pub fn cancel_active(&self, request_id: Option<u64>) {
        if !self.is_busy() {
            return;
        }
        if let Some(target_id) = request_id {
            if self.active_request_id.load(Ordering::SeqCst) != target_id {
                return;
            }
        }
        self.cancel_tx.send_modify(|v| *v = v.wrapping_add(1));
    }

    /// Cancel any running search owned by a disconnecting client connection.
    pub fn cancel_if_owner(&self, conn_id: u64) {
        if self.busy.load(Ordering::SeqCst) && self.active_conn_id.load(Ordering::SeqCst) == conn_id {
            self.cancel_tx.send_modify(|v| *v = v.wrapping_add(1));
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn submit_analyze(
        &self,
        conn_id: u64,
        request_id: u64,
        fen: String,
        depth: Option<u32>,
        multipv: Option<u8>,
        movetime_ms: Option<u64>,
        elo: Option<u32>,
        personality: Option<String>,
        side: Option<String>,
        reply_tx: mpsc::Sender<ServerMessage>,
    ) -> Result<()> {
        // Supersede any in-flight or queued search right away.
        let seq = self.latest_seq.fetch_add(1, Ordering::SeqCst) + 1;
        self.cancel_active(None);
        let depth = depth.unwrap_or(DEFAULT_DEPTH).clamp(1, MAX_DEPTH);
        let multipv = multipv.unwrap_or(DEFAULT_MULTIPV).clamp(1, MAX_MULTIPV);
        self.cmd_tx
            .send(EngineCommand::Analyze {
                conn_id,
                seq,
                request_id,
                fen,
                depth,
                multipv,
                movetime_ms: movetime_ms.map(|ms| ms.clamp(25, 60_000)),
                elo,
                personality,
                side,
                reply_tx,
            })
            .await
            .map_err(|_| anyhow!("Engine worker task is no longer running"))
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn submit_batch(
        &self,
        conn_id: u64,
        request_id: u64,
        positions: Vec<BatchPosition>,
        depth: Option<u32>,
        multipv: Option<u8>,
        movetime_ms: Option<u64>,
        skip_book: Option<bool>,
        reply_tx: mpsc::Sender<ServerMessage>,
    ) -> Result<()> {
        if positions.len() > MAX_BATCH_POSITIONS {
            bail!("Batch size {} exceeds limit {}", positions.len(), MAX_BATCH_POSITIONS);
        }
        let seq = self.latest_seq.fetch_add(1, Ordering::SeqCst) + 1;
        self.cancel_active(None);
        let depth = depth.unwrap_or(12).clamp(1, MAX_DEPTH);
        let multipv = multipv.unwrap_or(1).clamp(1, MAX_MULTIPV);
        self.cmd_tx
            .send(EngineCommand::BatchAnalyze {
                conn_id,
                seq,
                request_id,
                positions,
                depth,
                multipv,
                movetime_ms: movetime_ms.map(|ms| ms.clamp(25, 30_000)),
                skip_book: skip_book.unwrap_or(true),
                reply_tx,
            })
            .await
            .map_err(|_| anyhow!("Engine worker task is no longer running"))
    }

    pub async fn configure(
        &self,
        threads: Option<u32>,
        hash_mb: Option<u32>,
        multipv: Option<u8>,
        elo: Option<u32>,
        personality: Option<String>,
    ) -> Result<()> {
        self.cmd_tx
            .send(EngineCommand::Configure {
                threads,
                hash_mb,
                multipv,
                elo,
                personality,
            })
            .await
            .map_err(|_| anyhow!("Engine worker task is no longer running"))
    }

    pub async fn shutdown(&self) {
        self.cancel_active(None);
        let _ = self.cmd_tx.send(EngineCommand::Shutdown).await;
    }
}

struct UciRunner {
    child: Child,
    stdin: ChildStdin,
    lines: Lines<BufReader<ChildStdout>>,
    engine_path: PathBuf,
    engine_name: String,
    options: SupportedOptions,
    threads: u32,
    hash_mb: u32,
    multipv: u8,
    elo: u32,
    personality: String,
    cache: ZobristCache,
}

impl UciRunner {
    async fn start(mut settings: EngineSettings, cache: ZobristCache) -> Result<Self> {
        let resolved_threads = resolve_thread_count(settings.threads);
        settings.threads = resolved_threads;
        settings.hash_mb = settings.hash_mb.clamp(16, MAX_HASH_MB);
        settings.multipv = settings.multipv.clamp(1, MAX_MULTIPV);

        let mut cmd = Command::new(&settings.engine_path);
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);

        let mut child = cmd.spawn().with_context(|| {
            format!(
                "Failed to spawn native UCI engine binary at {}",
                settings.engine_path.display()
            )
        })?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| anyhow!("Failed to open stdin pipe for UCI engine"))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| anyhow!("Failed to open stdout pipe for UCI engine"))?;
        let lines = BufReader::new(stdout).lines();

        let mut runner = Self {
            child,
            stdin,
            lines,
            engine_path: settings.engine_path,
            engine_name: "Unknown UCI Engine".to_string(),
            options: SupportedOptions::default(),
            threads: settings.threads,
            hash_mb: settings.hash_mb,
            multipv: settings.multipv,
            elo: settings.elo,
            personality: settings.personality,
            cache,
        };

        runner.handshake().await?;
        runner.sync_options().await?;
        runner.wait_ready().await?;
        info!(
            "UCI engine ready: {} ({} threads, {} MB hash)",
            runner.engine_name, runner.threads, runner.hash_mb
        );
        Ok(runner)
    }

    fn info_snapshot(&self) -> EngineInfoSnapshot {
        EngineInfoSnapshot {
            engine_name: self.engine_name.clone(),
            engine_path: self.engine_path.display().to_string(),
            ready: true,
            threads: self.threads,
            hash_mb: self.hash_mb,
        }
    }

    async fn send_line(&mut self, line: &str) -> Result<()> {
        debug!(">> {line}");
        self.stdin.write_all(line.as_bytes()).await?;
        self.stdin.write_all(b"\n").await?;
        self.stdin.flush().await?;
        Ok(())
    }

    async fn handshake(&mut self) -> Result<()> {
        self.send_line("uci").await?;
        timeout(UCI_HANDSHAKE_TIMEOUT, async {
            while let Some(line) = self.lines.next_line().await? {
                debug!("<< {line}");
                if let Some(name) = line.strip_prefix("id name ") {
                    self.engine_name = name.trim().to_string();
                } else if line.starts_with("option name ") {
                    let lower = line.to_ascii_lowercase();
                    if lower.contains("option name threads ") {
                        self.options.threads = true;
                    } else if lower.contains("option name hash ") {
                        self.options.hash = true;
                    } else if lower.contains("option name multipv ") {
                        self.options.multipv = true;
                    } else if lower.contains("option name uci_limitstrength ")
                        || lower.contains("option name uci limitstrength ")
                    {
                        self.options.limit_strength = true;
                    } else if lower.contains("option name uci_elo ")
                        || lower.contains("option name uci elo ")
                    {
                        self.options.elo = true;
                    } else if lower.contains("option name personality ") {
                        self.options.personality = true;
                    }
                } else if line.trim() == "uciok" {
                    return Ok(());
                }
            }
            bail!("UCI engine exited before sending uciok")
        })
        .await
        .context("Timed out waiting for UCI engine handshake (uciok)")?
    }

    async fn wait_ready(&mut self) -> Result<()> {
        self.send_line("isready").await?;
        timeout(UCI_HANDSHAKE_TIMEOUT, async {
            while let Some(line) = self.lines.next_line().await? {
                if line.trim() == "readyok" {
                    return Ok(());
                }
            }
            bail!("UCI engine exited before sending readyok")
        })
        .await
        .context("Timed out waiting for UCI engine readyok")?
    }

    async fn sync_options(&mut self) -> Result<()> {
        if self.options.threads {
            self.send_line(&format!("setoption name Threads value {}", self.threads))
                .await?;
        }
        if self.options.hash {
            self.send_line(&format!("setoption name Hash value {}", self.hash_mb))
                .await?;
        }
        if self.options.multipv {
            self.send_line(&format!("setoption name MultiPV value {}", self.multipv))
                .await?;
        }
        if self.options.personality && !self.personality.is_empty() {
            let safe = sanitize_uci_value(&self.personality, 64);
            if !safe.is_empty() {
                self.send_line(&format!("setoption name Personality value {safe}"))
                    .await?;
            }
        }
        if self.options.limit_strength && self.options.elo {
            if self.elo > 0 && self.elo < 3500 {
                self.send_line("setoption name UCI_LimitStrength value true")
                    .await?;
                self.send_line(&format!("setoption name UCI_Elo value {}", self.elo))
                    .await?;
            } else {
                self.send_line("setoption name UCI_LimitStrength value false")
                    .await?;
            }
        }
        Ok(())
    }

    async fn apply_config(
        &mut self,
        threads: Option<u32>,
        hash_mb: Option<u32>,
        multipv: Option<u8>,
        elo: Option<u32>,
        personality: Option<String>,
    ) -> Result<()> {
        let mut changed = false;
        if let Some(t) = threads {
            let next = resolve_thread_count(t);
            if next != self.threads {
                self.threads = next;
                changed = true;
            }
        }
        if let Some(h) = hash_mb {
            let next = h.clamp(16, MAX_HASH_MB);
            if next != self.hash_mb {
                self.hash_mb = next;
                changed = true;
            }
        }
        if let Some(m) = multipv {
            let next = m.clamp(1, MAX_MULTIPV);
            if next != self.multipv {
                self.multipv = next;
                changed = true;
            }
        }
        if let Some(e) = elo {
            if e != self.elo {
                self.elo = e;
                changed = true;
            }
        }
        if let Some(p) = personality {
            let safe = sanitize_uci_value(&p, 64);
            if !safe.is_empty() && safe != self.personality {
                self.personality = safe;
                changed = true;
            }
        }
        if changed {
            self.sync_options().await?;
            self.wait_ready().await?;
        }
        Ok(())
    }

    async fn drain_until_bestmove(&mut self) -> Result<()> {
        let _ = timeout(STOP_DRAIN_TIMEOUT, async {
            while let Some(line) = self.lines.next_line().await? {
                if line.starts_with("bestmove") {
                    break;
                }
            }
            Ok::<(), anyhow::Error>(())
        })
        .await;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    async fn run_analyze(
        &mut self,
        request_id: u64,
        fen: &str,
        depth: u32,
        multipv: u8,
        movetime_ms: Option<u64>,
        elo: Option<u32>,
        personality: Option<&str>,
        side: Option<&str>,
        cancel_rx: &mut watch::Receiver<u64>,
        reply_tx: &mpsc::Sender<ServerMessage>,
    ) -> Result<()> {
        let started = Instant::now();
        let clean_fen = sanitize_uci_value(fen, 200);
        let (pos, zobrist) = ZobristCache::parse_and_hash(&clean_fen)?;
        let white_to_move = ZobristCache::is_white_to_move(&pos);

        let effective_elo = elo.unwrap_or(self.elo);
        let effective_personality = personality
            .map(|p| sanitize_uci_value(p, 64))
            .filter(|p| !p.is_empty())
            .unwrap_or_else(|| self.personality.clone());

        let cache_key =
            ZobristCache::build_key(zobrist, depth, multipv, effective_elo, &effective_personality);

        // Fast-path: return forced single-legal-move positions immediately without waking the engine.
        if let Some(forced) = ZobristCache::forced_single_move(&pos) {
            let moves =
                uci_to_analyzed_move(&forced, "forced", None, None, &clean_fen, side)
                    .into_iter()
                    .collect();
            let _ = reply_tx
                .send(ServerMessage::BestMove {
                    request_id,
                    fen: clean_fen,
                    best_move: Some(forced),
                    ponder: None,
                    moves,
                    depth: 0,
                    cache_hit: false,
                    is_forced: true,
                    elapsed_ms: started.elapsed().as_millis() as u64,
                })
                .await;
            return Ok(());
        }

        // Instant O(1) Zobrist transposition cache lookup.
        if let Some(hit) = self.cache.get(&cache_key) {
            let moves = hit
                .moves
                .into_iter()
                .map(|mut m| {
                    m.fen = clean_fen.clone();
                    m.side = side.map(|s| s.to_string());
                    m
                })
                .collect();
            let _ = reply_tx
                .send(ServerMessage::BestMove {
                    request_id,
                    fen: clean_fen,
                    best_move: hit.best_move,
                    ponder: hit.ponder,
                    moves,
                    depth: hit.depth,
                    cache_hit: true,
                    is_forced: false,
                    elapsed_ms: started.elapsed().as_millis() as u64,
                })
                .await;
            return Ok(());
        }

        // Apply per-request options if changed.
        if self.multipv != multipv
            || self.elo != effective_elo
            || self.personality != effective_personality
        {
            self.apply_config(
                None,
                None,
                Some(multipv),
                Some(effective_elo),
                Some(effective_personality.clone()),
            )
            .await?;
        }

        let outcome = self
            .execute_search(
                request_id,
                &clean_fen,
                white_to_move,
                depth,
                multipv,
                movetime_ms,
                side,
                true,
                cancel_rx,
                reply_tx,
            )
            .await?;

        if outcome.cancelled {
            return Ok(());
        }

        if outcome.best_move.is_some() || !outcome.moves.is_empty() {
            self.cache.put(
                cache_key,
                CachedAnalysis {
                    best_move: outcome.best_move.clone(),
                    ponder: outcome.ponder.clone(),
                    moves: outcome.moves.clone(),
                    depth: outcome.max_depth.max(depth),
                },
            );
        }

        let _ = reply_tx
            .send(ServerMessage::BestMove {
                request_id,
                fen: clean_fen,
                best_move: outcome.best_move,
                ponder: outcome.ponder,
                moves: outcome.moves,
                depth: outcome.max_depth,
                cache_hit: false,
                is_forced: false,
                elapsed_ms: started.elapsed().as_millis() as u64,
            })
            .await;

        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    async fn run_batch(
        &mut self,
        request_id: u64,
        positions: Vec<BatchPosition>,
        depth: u32,
        multipv: u8,
        movetime_ms: Option<u64>,
        skip_book: bool,
        cancel_rx: &mut watch::Receiver<u64>,
        reply_tx: &mpsc::Sender<ServerMessage>,
    ) -> Result<()> {
        let started = Instant::now();
        let total = positions.len();
        let completed = Arc::new(AtomicUsize::new(0));
        let cache_hits = Arc::new(AtomicUsize::new(0));
        let skipped = Arc::new(AtomicUsize::new(0));
        let cancelled = Arc::new(AtomicBool::new(false));

        // Mark current cancellation generation before entering the batch loop.
        let _ = *cancel_rx.borrow_and_update();

        // Pre-filter invalid, book, forced, and Zobrist-cached positions in < 1 ms.
        let mut pending: VecDeque<(BatchPosition, String, bool, u64)> = VecDeque::new();
        for item in positions {
            if cancel_rx.has_changed().unwrap_or(false) {
                cancelled.store(true, Ordering::SeqCst);
                break;
            }

            let clean_fen = sanitize_uci_value(&item.fen, 200);
            let (pos, zobrist) = match ZobristCache::parse_and_hash(&clean_fen) {
                Ok(pair) => pair,
                Err(err) => {
                    skipped.fetch_add(1, Ordering::SeqCst);
                    completed.fetch_add(1, Ordering::SeqCst);
                    let _ = reply_tx
                        .send(ServerMessage::BatchResult {
                            request_id,
                            ply: item.ply,
                            fen: clean_fen,
                            best_move: None,
                            moves: vec![],
                            depth: 0,
                            cache_hit: false,
                            is_forced: false,
                            skipped: true,
                            skip_reason: Some(err.to_string()),
                        })
                        .await;
                    continue;
                }
            };

            if skip_book && ZobristCache::is_opening_book_position(zobrist) {
                skipped.fetch_add(1, Ordering::SeqCst);
                completed.fetch_add(1, Ordering::SeqCst);
                let _ = reply_tx
                    .send(ServerMessage::BatchResult {
                        request_id,
                        ply: item.ply,
                        fen: clean_fen,
                        best_move: None,
                        moves: vec![],
                        depth: 0,
                        cache_hit: false,
                        is_forced: false,
                        skipped: true,
                        skip_reason: Some("opening_book".to_string()),
                    })
                    .await;
                continue;
            }

            if let Some(forced) = item
                .forced_move
                .clone()
                .or_else(|| ZobristCache::forced_single_move(&pos))
            {
                skipped.fetch_add(1, Ordering::SeqCst);
                completed.fetch_add(1, Ordering::SeqCst);
                let forced_move =
                    uci_to_analyzed_move(&forced, "forced", None, None, &clean_fen, None);
                let _ = reply_tx
                    .send(ServerMessage::BatchResult {
                        request_id,
                        ply: item.ply,
                        fen: clean_fen,
                        best_move: Some(forced),
                        moves: forced_move.into_iter().collect(),
                        depth: 0,
                        cache_hit: false,
                        is_forced: true,
                        skipped: true,
                        skip_reason: Some("forced_move".to_string()),
                    })
                    .await;
                continue;
            }

            let cache_key =
                ZobristCache::build_key(zobrist, depth, multipv, self.elo, &self.personality);
            if let Some(hit) = self.cache.get(&cache_key) {
                cache_hits.fetch_add(1, Ordering::SeqCst);
                completed.fetch_add(1, Ordering::SeqCst);
                let _ = reply_tx
                    .send(ServerMessage::BatchResult {
                        request_id,
                        ply: item.ply,
                        fen: clean_fen,
                        best_move: hit.best_move,
                        moves: hit.moves,
                        depth: hit.depth,
                        cache_hit: true,
                        is_forced: false,
                        skipped: false,
                        skip_reason: None,
                    })
                    .await;
                continue;
            }

            let white_to_move = ZobristCache::is_white_to_move(&pos);
            pending.push_back((item, clean_fen, white_to_move, zobrist));
        }

        // Bounded parallel pool (2-4 native engine workers dividing available threads).
        if !cancelled.load(Ordering::SeqCst) && !pending.is_empty() {
            let use_parallel = pending.len() >= 4 && self.threads >= 2;
            let pool_size = if use_parallel {
                (self.threads / 2).clamp(2, 4) as usize
            } else {
                1
            };

            let mut spawned_workers: Vec<UciRunner> = Vec::new();
            if pool_size > 1 {
                let threads_per_worker = (self.threads / pool_size as u32).max(1);
                let hash_per_worker = (self.hash_mb / pool_size as u32).max(16);
                let worker_settings = EngineSettings {
                    engine_path: self.engine_path.clone(),
                    threads: threads_per_worker,
                    hash_mb: hash_per_worker,
                    multipv,
                    elo: self.elo,
                    personality: self.personality.clone(),
                };
                for _ in 0..pool_size {
                    match UciRunner::start(worker_settings.clone(), self.cache.clone()).await {
                        Ok(w) => spawned_workers.push(w),
                        Err(err) => {
                            warn!("Could not spawn parallel batch worker: {err}");
                            break;
                        }
                    }
                }
            }

            if spawned_workers.len() >= 2 {
                info!(
                    "Running PGN batch {} with {} parallel native workers ({} plies queued)",
                    request_id,
                    spawned_workers.len(),
                    pending.len()
                );
                let queue = Arc::new(Mutex::new(pending));
                let mut handles = Vec::with_capacity(spawned_workers.len());
                for mut worker in spawned_workers {
                    let q = queue.clone();
                    let cache = self.cache.clone();
                    let tx = reply_tx.clone();
                    let mut worker_cancel = cancel_rx.clone();
                    let _ = *worker_cancel.borrow_and_update();
                    let completed = completed.clone();
                    let cache_hits = cache_hits.clone();
                    let cancelled = cancelled.clone();
                    let elo = self.elo;
                    let personality = self.personality.clone();

                    handles.push(tokio::spawn(async move {
                        while !cancelled.load(Ordering::SeqCst) {
                            if worker_cancel.has_changed().unwrap_or(false) {
                                cancelled.store(true, Ordering::SeqCst);
                                break;
                            }
                            let next = q.lock().await.pop_front();
                            let Some((item, clean_fen, white_to_move, zobrist)) = next else {
                                break;
                            };

                            let cache_key =
                                ZobristCache::build_key(zobrist, depth, multipv, elo, &personality);
                            if let Some(hit) = cache.get(&cache_key) {
                                cache_hits.fetch_add(1, Ordering::SeqCst);
                                completed.fetch_add(1, Ordering::SeqCst);
                                let _ = tx
                                    .send(ServerMessage::BatchResult {
                                        request_id,
                                        ply: item.ply,
                                        fen: clean_fen,
                                        best_move: hit.best_move,
                                        moves: hit.moves,
                                        depth: hit.depth,
                                        cache_hit: true,
                                        is_forced: false,
                                        skipped: false,
                                        skip_reason: None,
                                    })
                                    .await;
                                continue;
                            }

                            match worker
                                .execute_search(
                                    request_id,
                                    &clean_fen,
                                    white_to_move,
                                    depth,
                                    multipv,
                                    movetime_ms,
                                    None,
                                    false,
                                    &mut worker_cancel,
                                    &tx,
                                )
                                .await
                            {
                                Ok(outcome) => {
                                    if outcome.cancelled {
                                        cancelled.store(true, Ordering::SeqCst);
                                        break;
                                    }
                                    if outcome.best_move.is_some() || !outcome.moves.is_empty() {
                                        cache.put(
                                            cache_key,
                                            CachedAnalysis {
                                                best_move: outcome.best_move.clone(),
                                                ponder: outcome.ponder.clone(),
                                                moves: outcome.moves.clone(),
                                                depth: outcome.max_depth.max(depth),
                                            },
                                        );
                                    }
                                    completed.fetch_add(1, Ordering::SeqCst);
                                    let _ = tx
                                        .send(ServerMessage::BatchResult {
                                            request_id,
                                            ply: item.ply,
                                            fen: clean_fen,
                                            best_move: outcome.best_move,
                                            moves: outcome.moves,
                                            depth: outcome.max_depth,
                                            cache_hit: false,
                                            is_forced: false,
                                            skipped: false,
                                            skip_reason: None,
                                        })
                                        .await;
                                }
                                Err(err) => {
                                    warn!("Parallel batch worker error on ply {}: {err}", item.ply);
                                    break;
                                }
                            }
                        }
                        worker.shutdown().await;
                    }));
                }

                for h in handles {
                    let _ = h.await;
                }
            } else {
                // Clean up any single extra worker before falling back to the primary runner.
                for mut extra in spawned_workers {
                    extra.shutdown().await;
                }
                while let Some((item, clean_fen, white_to_move, zobrist)) = pending.pop_front() {
                    if cancel_rx.has_changed().unwrap_or(false) {
                        cancelled.store(true, Ordering::SeqCst);
                        break;
                    }
                    let cache_key = ZobristCache::build_key(
                        zobrist,
                        depth,
                        multipv,
                        self.elo,
                        &self.personality,
                    );
                    let outcome = self
                        .execute_search(
                            request_id,
                            &clean_fen,
                            white_to_move,
                            depth,
                            multipv,
                            movetime_ms,
                            None,
                            false,
                            cancel_rx,
                            reply_tx,
                        )
                        .await?;

                    if outcome.cancelled {
                        cancelled.store(true, Ordering::SeqCst);
                        break;
                    }

                    if outcome.best_move.is_some() || !outcome.moves.is_empty() {
                        self.cache.put(
                            cache_key,
                            CachedAnalysis {
                                best_move: outcome.best_move.clone(),
                                ponder: outcome.ponder.clone(),
                                moves: outcome.moves.clone(),
                                depth: outcome.max_depth.max(depth),
                            },
                        );
                    }

                    completed.fetch_add(1, Ordering::SeqCst);
                    let _ = reply_tx
                        .send(ServerMessage::BatchResult {
                            request_id,
                            ply: item.ply,
                            fen: clean_fen,
                            best_move: outcome.best_move,
                            moves: outcome.moves,
                            depth: outcome.max_depth,
                            cache_hit: false,
                            is_forced: false,
                            skipped: false,
                            skip_reason: None,
                        })
                        .await;
                }
            }
        }

        let _ = reply_tx
            .send(ServerMessage::BatchComplete {
                request_id,
                total,
                completed: completed.load(Ordering::SeqCst),
                cache_hits: cache_hits.load(Ordering::SeqCst),
                skipped: skipped.load(Ordering::SeqCst),
                cancelled: cancelled.load(Ordering::SeqCst),
                elapsed_ms: started.elapsed().as_millis() as u64,
            })
            .await;

        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    async fn execute_search(
        &mut self,
        request_id: u64,
        clean_fen: &str,
        white_to_move: bool,
        depth: u32,
        multipv: u8,
        movetime_ms: Option<u64>,
        side: Option<&str>,
        stream_updates: bool,
        cancel_rx: &mut watch::Receiver<u64>,
        reply_tx: &mpsc::Sender<ServerMessage>,
    ) -> Result<SearchOutcome> {
        let _ = *cancel_rx.borrow_and_update();

        self.send_line(&format!("position fen {clean_fen}")).await?;
        let go_cmd = if let Some(ms) = movetime_ms {
            format!("go movetime {ms}")
        } else {
            format!("go depth {depth}")
        };
        self.send_line(&go_cmd).await?;

        let mut best_by_mpv: BTreeMap<u8, ParsedInfo> = BTreeMap::new();
        let mut max_depth = 0u32;
        let mut best_move: Option<String> = None;
        let mut ponder: Option<String> = None;
        let mut cancelled = false;
        let mut last_update_at = Instant::now() - EVAL_UPDATE_THROTTLE;
        let mut last_streamed_depth = 0u32;

        loop {
            tokio::select! {
                changed = cancel_rx.changed() => {
                    if changed.is_ok() || changed.is_err() {
                        let _ = self.send_line("stop").await;
                        let _ = self.drain_until_bestmove().await;
                        cancelled = true;
                        break;
                    }
                }
                next_line = self.lines.next_line() => {
                    let Some(line) = next_line? else {
                        bail!("UCI engine process closed stdout unexpectedly");
                    };
                    if line.starts_with("info ") {
                        if let Some(parsed) = parse_uci_info(&line, white_to_move) {
                            if parsed.multipv > multipv {
                                continue;
                            }
                            if parsed.depth >= max_depth {
                                max_depth = parsed.depth;
                            }
                            let should_replace = best_by_mpv
                                .get(&parsed.multipv)
                                .map(|prev| parsed.depth >= prev.depth)
                                .unwrap_or(true);
                            if should_replace {
                                best_by_mpv.insert(parsed.multipv, parsed.clone());
                            }
                            if stream_updates && !parsed.pv.is_empty() {
                                let should_emit = parsed.depth > last_streamed_depth
                                    || last_update_at.elapsed() >= EVAL_UPDATE_THROTTLE;
                                if should_emit {
                                    last_update_at = Instant::now();
                                    if parsed.depth > last_streamed_depth {
                                        last_streamed_depth = parsed.depth;
                                    }
                                    let score_formatted = format_eval_white(parsed.score_cp, parsed.mate);
                                    let _ = reply_tx.try_send(ServerMessage::EvalUpdate {
                                        request_id,
                                        fen: clean_fen.to_string(),
                                        depth: parsed.depth,
                                        seldepth: parsed.seldepth,
                                        multipv: parsed.multipv,
                                        score_cp: parsed.score_cp,
                                        mate: parsed.mate,
                                        score_formatted,
                                        pv: parsed.pv,
                                        nodes: parsed.nodes,
                                        nps: parsed.nps,
                                    });
                                }
                            }
                        }
                    } else if line.starts_with("bestmove") {
                        let mut parts = line.split_whitespace();
                        let _ = parts.next(); // "bestmove"
                        if let Some(bm) = parts.next() {
                            if bm != "(none)" && bm.len() >= 4 {
                                best_move = Some(bm.to_string());
                            }
                        }
                        if parts.next() == Some("ponder") {
                            if let Some(pm) = parts.next() {
                                if pm != "(none)" && pm.len() >= 4 {
                                    ponder = Some(pm.to_string());
                                }
                            }
                        }
                        break;
                    }
                }
            }
        }

        let mut moves: Vec<AnalyzedMove> = best_by_mpv
            .into_values()
            .filter_map(|info| {
                let first = info.pv.first()?;
                let formatted = format_eval_white(info.score_cp, info.mate);
                let mut m = uci_to_analyzed_move(
                    first,
                    &formatted,
                    info.score_cp,
                    info.mate,
                    clean_fen,
                    side,
                )?;
                m.pv = info.pv;
                Some(m)
            })
            .collect();

        if moves.is_empty() {
            if let Some(ref bm) = best_move {
                if let Some(m) = uci_to_analyzed_move(bm, "0.00", Some(0), None, clean_fen, side) {
                    moves.push(m);
                }
            }
        }

        Ok(SearchOutcome {
            best_move,
            ponder,
            moves,
            max_depth,
            cancelled,
        })
    }

    async fn shutdown(&mut self) {
        let _ = self.send_line("quit").await;
        match timeout(Duration::from_millis(1500), self.child.wait()).await {
            Ok(_) => {}
            Err(_) => {
                let _ = self.child.kill().await;
            }
        }
    }
}

struct SearchOutcome {
    best_move: Option<String>,
    ponder: Option<String>,
    moves: Vec<AnalyzedMove>,
    max_depth: u32,
    cancelled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedInfo {
    pub depth: u32,
    pub seldepth: Option<u32>,
    pub multipv: u8,
    pub score_cp: Option<i32>,
    pub mate: Option<i32>,
    pub nodes: Option<u64>,
    pub nps: Option<u64>,
    pub pv: Vec<String>,
}

/// Parse a UCI `info ...` line and normalize scores to White's perspective.
pub fn parse_uci_info(line: &str, white_to_move: bool) -> Option<ParsedInfo> {
    if !line.starts_with("info ") || line.contains(" string ") {
        return None;
    }

    let tokens: Vec<&str> = line.split_whitespace().collect();
    let mut depth = None;
    let mut seldepth = None;
    let mut multipv = 1u8;
    let mut score_cp = None;
    let mut mate = None;
    let mut nodes = None;
    let mut nps = None;
    let mut pv = Vec::new();

    let mut i = 1;
    while i < tokens.len() {
        match tokens[i] {
            "depth" if i + 1 < tokens.len() => {
                depth = tokens[i + 1].parse().ok();
                i += 2;
            }
            "seldepth" if i + 1 < tokens.len() => {
                seldepth = tokens[i + 1].parse().ok();
                i += 2;
            }
            "multipv" if i + 1 < tokens.len() => {
                multipv = tokens[i + 1].parse::<u8>().unwrap_or(1).max(1);
                i += 2;
            }
            "score" if i + 2 < tokens.len() => {
                let kind = tokens[i + 1];
                if let Ok(mut val) = tokens[i + 2].parse::<i32>() {
                    if !white_to_move {
                        val = -val;
                    }
                    if kind == "cp" {
                        score_cp = Some(val);
                        mate = None;
                    } else if kind == "mate" {
                        mate = Some(val);
                        score_cp = None;
                    }
                }
                i += 3;
            }
            "nodes" if i + 1 < tokens.len() => {
                nodes = tokens[i + 1].parse().ok();
                i += 2;
            }
            "nps" if i + 1 < tokens.len() => {
                nps = tokens[i + 1].parse().ok();
                i += 2;
            }
            "pv" => {
                pv = tokens[i + 1..].iter().map(|s| s.to_string()).collect();
                break;
            }
            _ => {
                i += 1;
            }
        }
    }

    let depth = depth?;
    if pv.is_empty() && score_cp.is_none() && mate.is_none() {
        return None;
    }

    Some(ParsedInfo {
        depth,
        seldepth,
        multipv,
        score_cp,
        mate,
        nodes,
        nps,
        pv,
    })
}

fn uci_to_analyzed_move(
    uci: &str,
    eval: &str,
    score_cp: Option<i32>,
    mate: Option<i32>,
    fen: &str,
    side: Option<&str>,
) -> Option<AnalyzedMove> {
    if uci.len() < 4 {
        return None;
    }
    let promotion = if uci.len() > 4 {
        Some(uci[4..5].to_string())
    } else {
        None
    };
    Some(AnalyzedMove {
        from: uci[0..2].to_string(),
        to: uci[2..4].to_string(),
        promotion,
        eval: eval.to_string(),
        score_cp,
        mate,
        pv: vec![uci.to_string()],
        fen: fen.to_string(),
        side: side.map(|s| s.to_string()),
    })
}

fn is_engine_crash_error(err: &anyhow::Error) -> bool {
    let msg = err.to_string().to_ascii_lowercase();
    msg.contains("closed stdout")
        || msg.contains("broken pipe")
        || msg.contains("unexpectedly")
        || msg.contains("exited before")
        || msg.contains("os error 32")
}

async fn restart_runner(
    settings: &EngineSettings,
    cache: &ZobristCache,
    info: &Arc<Mutex<EngineInfoSnapshot>>,
) -> Option<UciRunner> {
    {
        let mut snap = info.lock().await;
        snap.ready = false;
    }
    for attempt in 1..=MAX_RESTART_ATTEMPTS {
        warn!("Attempting UCI engine restart ({attempt}/{MAX_RESTART_ATTEMPTS})...");
        match UciRunner::start(settings.clone(), cache.clone()).await {
            Ok(restarted) => {
                *info.lock().await = restarted.info_snapshot();
                return Some(restarted);
            }
            Err(err) => {
                warn!("Restart attempt {attempt} failed: {err}");
                tokio::time::sleep(Duration::from_millis(150 * u64::from(attempt))).await;
            }
        }
    }
    None
}

pub fn resolve_thread_count(requested: u32) -> u32 {
    if requested == 0 {
        std::thread::available_parallelism()
            .map(|n| (n.get() as u32).saturating_sub(1).max(1))
            .unwrap_or(1)
            .clamp(1, MAX_THREADS)
    } else {
        requested.clamp(1, MAX_THREADS)
    }
}

/// Discover a Stockfish / Komodo / Dragon UCI engine binary automatically if `--engine` is omitted.
pub fn discover_engine_binary(explicit: Option<PathBuf>) -> Result<PathBuf> {
    if let Some(path) = explicit {
        if !path.exists() || !path.is_file() {
            bail!("Configured engine binary not found: {}", path.display());
        }
        return path
            .canonicalize()
            .with_context(|| format!("Failed to resolve engine path: {}", path.display()));
    }

    let candidates = [
        "stockfish",
        "stockfish.exe",
        "komodo",
        "komodo.exe",
        "komodo-dragon",
        "dragon",
        "dragon.exe",
        "komodo-14",
    ];

    if let Some(path_var) = env::var_os("PATH") {
        for dir in env::split_paths(&path_var) {
            for name in &candidates {
                let candidate = dir.join(name);
                if is_executable_file(&candidate) {
                    return Ok(candidate);
                }
            }
        }
    }

    // Check ./engines/ and ./ as convenient local fallbacks.
    if let Ok(cwd) = env::current_dir() {
        for local_dir in [cwd.join("engines"), cwd] {
            for name in &candidates {
                let candidate = local_dir.join(name);
                if is_executable_file(&candidate) {
                    return Ok(candidate);
                }
            }
        }
    }

    bail!(
        "No UCI chess engine found in PATH or ./engines/. Pass --engine /path/to/stockfish (or place stockfish/komodo inside ./engines/)."
    )
}

fn is_executable_file(path: &Path) -> bool {
    path.exists() && path.is_file()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_info_line_and_flips_black_score() {
        let line = "info depth 18 seldepth 25 multipv 2 score cp 42 nodes 123456 nps 987654 pv e7e5 g1f3 b8c6";
        let white = parse_uci_info(line, true).unwrap();
        assert_eq!(white.depth, 18);
        assert_eq!(white.seldepth, Some(25));
        assert_eq!(white.multipv, 2);
        assert_eq!(white.score_cp, Some(42));
        assert_eq!(white.pv, vec!["e7e5", "g1f3", "b8c6"]);

        let black = parse_uci_info(line, false).unwrap();
        assert_eq!(black.score_cp, Some(-42));
    }

    #[test]
    fn parses_mate_score_and_ignores_info_strings() {
        let mate_line = "info depth 12 multipv 1 score mate 3 pv d1h5 g7g6 h5e5";
        let info = parse_uci_info(mate_line, false).unwrap();
        assert_eq!(info.mate, Some(-3));
        assert_eq!(info.score_cp, None);

        assert!(parse_uci_info("info string NNUE evaluation enabled", true).is_none());
    }
}
