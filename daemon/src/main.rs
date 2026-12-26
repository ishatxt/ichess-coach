mod cache;
mod engine;
mod protocol;

use std::net::{Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use anyhow::Result;
use clap::Parser;
use futures_util::{SinkExt, StreamExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use tokio_tungstenite::accept_hdr_async_with_config;
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::http::{header::ORIGIN, Response as HttpResponse, StatusCode};
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::Message;
use tracing::{debug, info, warn};

use crate::cache::ZobristCache;
use crate::engine::{discover_engine_binary, EngineHandle, EngineSettings};
use crate::protocol::{ClientMessage, ServerMessage};

const MAX_WS_MESSAGE_BYTES: usize = 4 * 1024 * 1024;
const MAX_WS_FRAME_BYTES: usize = 1024 * 1024;

#[derive(Debug, Parser)]
#[command(
    name = "ichess-daemon",
    version,
    about = "Optional loopback-only native UCI engine daemon for iChess Coach"
)]
struct Args {
    /// Loopback port to listen on (always bound strictly to 127.0.0.1).
    #[arg(short, long, default_value_t = 27182)]
    port: u16,

    /// Path to native UCI engine binary (e.g. Stockfish or Komodo). Auto-detected from PATH if omitted.
    #[arg(short, long)]
    engine: Option<PathBuf>,

    /// CPU threads (0 = auto-detect available CPU cores).
    #[arg(short, long, default_value_t = 0)]
    threads: u32,

    /// Engine transposition hash table size in MB.
    #[arg(long = "hash", default_value_t = 256)]
    hash_mb: u32,

    /// Maximum entries kept in the Zobrist-keyed LRU position cache.
    #[arg(long, default_value_t = 10000)]
    cache_size: usize,

    /// Optional Chrome/Edge extension ID allowlist (locks access to a single extension ID).
    #[arg(long)]
    allow_extension_id: Option<String>,
}

static NEXT_CONN_ID: AtomicU64 = AtomicU64::new(1);

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    let args = Args::parse();
    let engine_path = match discover_engine_binary(args.engine) {
        Ok(p) => p,
        Err(err) => {
            eprintln!("Error: {err}");
            eprintln!("Example: ./target/release/ichess-daemon --engine /path/to/stockfish");
            std::process::exit(1);
        }
    };
    let cache = ZobristCache::new(args.cache_size);

    let engine = EngineHandle::spawn(
        EngineSettings {
            engine_path,
            threads: args.threads,
            hash_mb: args.hash_mb,
            multipv: 3,
            elo: 3500,
            personality: "Default".to_string(),
        },
        cache,
    )
    .await?;

    // Loopback-only security: strictly bind 127.0.0.1 (never 0.0.0.0).
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, args.port));
    let bind_str = ServerMessage::loopback_bind_str(args.port);
    let listener = TcpListener::bind(addr).await?;
    info!("iChess native daemon listening on ws://{bind_str} (Origin: chrome-extension:// only)");

    let allow_ext_id = args
        .allow_extension_id
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());
    let allow_ext_id = Arc::new(allow_ext_id);

    loop {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {
                info!("Received Ctrl+C, shutting down cleanly...");
                engine.shutdown().await;
                break;
            }
            accepted = listener.accept() => {
                match accepted {
                    Ok((stream, peer)) => {
                        let engine_clone = engine.clone();
                        let bind_clone = bind_str.clone();
                        let allow_clone = allow_ext_id.clone();
                        tokio::spawn(async move {
                            if let Err(err) = handle_connection(stream, peer, engine_clone, bind_clone, allow_clone).await {
                                debug!("Connection {peer} closed: {err}");
                            }
                        });
                    }
                    Err(err) => {
                        warn!("Accept error: {err}");
                    }
                }
            }
        }
    }

    Ok(())
}

/// Validates that the incoming WebSocket `Origin` strictly starts with `chrome-extension://`
/// and contains a valid Chrome/Edge extension ID (and matches `--allow-extension-id` if set).
fn validate_extension_origin(origin: Option<&str>, allow_ext_id: Option<&str>) -> bool {
    let Some(raw) = origin else {
        return false;
    };
    let trimmed = raw.trim();
    let Some(rest) = trimmed.strip_prefix("chrome-extension://") else {
        return false;
    };
    let id = rest.split('/').next().unwrap_or("").to_ascii_lowercase();
    let valid_id = id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b));
    if !valid_id {
        return false;
    }
    if let Some(expected) = allow_ext_id {
        return id == expected.to_ascii_lowercase();
    }
    true
}

async fn handle_connection(
    stream: TcpStream,
    peer: SocketAddr,
    engine: EngineHandle,
    bind_str: String,
    allow_ext_id: Arc<Option<String>>,
) -> Result<()> {
    let mut ws_config = WebSocketConfig::default();
    ws_config.max_message_size = Some(MAX_WS_MESSAGE_BYTES);
    ws_config.max_frame_size = Some(MAX_WS_FRAME_BYTES);

    let origin_check_allow = allow_ext_id.clone();
    let callback = |req: &Request, response: Response| -> Result<Response, ErrorResponse> {
        let origin = req
            .headers()
            .get(ORIGIN)
            .and_then(|v| v.to_str().ok());

        if !validate_extension_origin(origin, origin_check_allow.as_deref()) {
            warn!("Rejected WebSocket connection from {peer} with Origin={origin:?}");
            let err_resp = HttpResponse::builder()
                .status(StatusCode::FORBIDDEN)
                .header("Content-Type", "text/plain; charset=utf-8")
                .body(Some(
                    "Forbidden: iChess daemon only accepts chrome-extension:// origins".to_string(),
                ))
                .expect("static HTTP response is valid");
            return Err(err_resp);
        }
        Ok(response)
    };

    let ws_stream = accept_hdr_async_with_config(stream, callback, Some(ws_config)).await?;
    let conn_id = NEXT_CONN_ID.fetch_add(1, Ordering::SeqCst);
    info!("Accepted extension client #{conn_id} from {peer}");

    let (mut ws_tx, mut ws_rx) = ws_stream.split();
    let (reply_tx, mut reply_rx) = mpsc::channel::<ServerMessage>(256);

    // Send initial status snapshot immediately on connect.
    let _ = reply_tx.send(engine.status_message(bind_str.clone()).await).await;

    let writer_task = tokio::spawn(async move {
        while let Some(msg) = reply_rx.recv().await {
            match serde_json::to_string(&msg) {
                Ok(json) => {
                    if ws_tx.send(Message::Text(json)).await.is_err() {
                        break;
                    }
                }
                Err(err) => {
                    warn!("Serialization error: {err}");
                }
            }
        }
    });

    while let Some(frame) = ws_rx.next().await {
        match frame {
            Ok(Message::Text(text)) => {
                match serde_json::from_str::<ClientMessage>(&text) {
                    Ok(client_msg) => {
                        handle_client_message(conn_id, client_msg, &engine, &bind_str, &reply_tx)
                            .await;
                    }
                    Err(err) => {
                        let _ = reply_tx
                            .send(ServerMessage::error(
                                None,
                                "invalid_message",
                                format!("Invalid JSON message: {err}"),
                            ))
                            .await;
                    }
                }
            }
            Ok(Message::Ping(payload)) => {
                debug!("Received WS ping ({} bytes) from client #{conn_id}", payload.len());
            }
            Ok(Message::Close(_)) => break,
            Ok(_) => {}
            Err(err) => {
                debug!("WebSocket read error for client #{conn_id}: {err}");
                break;
            }
        }
    }

    engine.cancel_if_owner(conn_id);
    drop(reply_tx);
    let _ = writer_task.await;
    info!("Disconnected extension client #{conn_id}");
    Ok(())
}

async fn handle_client_message(
    conn_id: u64,
    msg: ClientMessage,
    engine: &EngineHandle,
    bind_str: &str,
    reply_tx: &mpsc::Sender<ServerMessage>,
) {
    match msg {
        ClientMessage::Ping => {
            let _ = reply_tx
                .send(ServerMessage::Pong {
                    uptime_ms: engine.uptime_ms(),
                    busy: engine.is_busy(),
                    cache: engine.cache().stats(),
                })
                .await;
        }
        ClientMessage::CacheStats => {
            let _ = reply_tx
                .send(ServerMessage::CacheStats {
                    cache: engine.cache().stats(),
                })
                .await;
        }
        ClientMessage::CacheClear => {
            let stats = engine.cache().clear();
            let _ = reply_tx.send(ServerMessage::CacheStats { cache: stats }).await;
        }
        ClientMessage::Stop { request_id } => {
            engine.cancel_active(request_id);
        }
        ClientMessage::Configure {
            threads,
            hash_mb,
            multipv,
            elo,
            personality,
        } => {
            if let Err(err) = engine
                .configure(threads, hash_mb, multipv, elo, personality)
                .await
            {
                let _ = reply_tx
                    .send(ServerMessage::error(None, "config_error", err.to_string()))
                    .await;
            } else {
                let _ = reply_tx
                    .send(engine.status_message(bind_str.to_string()).await)
                    .await;
            }
        }
        ClientMessage::Analyze {
            request_id,
            fen,
            depth,
            multipv,
            movetime_ms,
            elo,
            personality,
            side,
        } => {
            if let Err(err) = engine
                .submit_analyze(
                    conn_id,
                    request_id,
                    fen,
                    depth,
                    multipv,
                    movetime_ms,
                    elo,
                    personality,
                    side,
                    reply_tx.clone(),
                )
                .await
            {
                let _ = reply_tx
                    .send(ServerMessage::error(
                        Some(request_id),
                        "analyze_rejected",
                        err.to_string(),
                    ))
                    .await;
            }
        }
        ClientMessage::BatchAnalyze {
            request_id,
            positions,
            depth,
            multipv,
            movetime_ms,
            skip_book,
        } => {
            if let Err(err) = engine
                .submit_batch(
                    conn_id,
                    request_id,
                    positions,
                    depth,
                    multipv,
                    movetime_ms,
                    skip_book,
                    reply_tx.clone(),
                )
                .await
            {
                let _ = reply_tx
                    .send(ServerMessage::error(
                        Some(request_id),
                        "batch_rejected",
                        err.to_string(),
                    ))
                    .await;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_chrome_extension_origins_strictly() {
        let valid_id = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        assert!(validate_extension_origin(Some(valid_id), None));
        assert!(validate_extension_origin(
            Some(valid_id),
            Some("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
        ));
        assert!(!validate_extension_origin(
            Some(valid_id),
            Some("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
        ));
        assert!(!validate_extension_origin(Some("https://evil.com"), None));
        assert!(!validate_extension_origin(Some("http://127.0.0.1:3000"), None));
        assert!(!validate_extension_origin(Some("chrome-extension://invalid"), None));
        assert!(!validate_extension_origin(None, None));
    }
}
