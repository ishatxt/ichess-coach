use std::net::Ipv4Addr;

use serde::{Deserialize, Serialize};

/// Maximum number of positions accepted in a single `batch_analyze` request.
pub const MAX_BATCH_POSITIONS: usize = 2000;
/// Maximum allowed search depth.
pub const MAX_DEPTH: u32 = 40;
/// Maximum allowed MultiPV lines.
pub const MAX_MULTIPV: u8 = 10;
/// Maximum allowed CPU threads.
pub const MAX_THREADS: u32 = 256;
/// Maximum allowed hash table size in MB.
pub const MAX_HASH_MB: u32 = 8192;

/// Single position item sent inside a `batch_analyze` request.
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct BatchPosition {
    pub ply: usize,
    pub fen: String,
    #[serde(default, alias = "legalMoveCount")]
    pub legal_move_count: Option<usize>,
    #[serde(default, alias = "forcedMove")]
    pub forced_move: Option<String>,
}

/// Incoming JSON message from the iChess browser extension.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientMessage {
    Analyze {
        #[serde(alias = "requestId")]
        request_id: u64,
        fen: String,
        #[serde(default)]
        depth: Option<u32>,
        #[serde(default, alias = "multiPv")]
        multipv: Option<u8>,
        #[serde(default, alias = "movetimeMs")]
        movetime_ms: Option<u64>,
        #[serde(default)]
        elo: Option<u32>,
        #[serde(default)]
        personality: Option<String>,
        #[serde(default)]
        side: Option<String>,
    },
    Stop {
        #[serde(default, alias = "requestId")]
        request_id: Option<u64>,
    },
    BatchAnalyze {
        #[serde(alias = "requestId")]
        request_id: u64,
        positions: Vec<BatchPosition>,
        #[serde(default)]
        depth: Option<u32>,
        #[serde(default, alias = "multiPv")]
        multipv: Option<u8>,
        #[serde(default, alias = "movetimeMs")]
        movetime_ms: Option<u64>,
        #[serde(default, alias = "skipBook")]
        skip_book: Option<bool>,
    },
    Configure {
        #[serde(default)]
        threads: Option<u32>,
        #[serde(default, alias = "hashMb")]
        hash_mb: Option<u32>,
        #[serde(default, alias = "multiPv")]
        multipv: Option<u8>,
        #[serde(default)]
        elo: Option<u32>,
        #[serde(default)]
        personality: Option<String>,
    },
    Ping,
    CacheStats,
    CacheClear,
}

/// One principal variation line formatted for the extension UI.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AnalyzedMove {
    pub from: String,
    pub to: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub promotion: Option<String>,
    /// Score normalized to White's perspective (`+0.42`, `-1.10`, `#3`, `book`).
    pub eval: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub score_cp: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mate: Option<i32>,
    #[serde(default)]
    pub pv: Vec<String>,
    pub fen: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub side: Option<String>,
}

/// Snapshot of Zobrist LRU cache counters.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CacheStatsSnapshot {
    pub size: usize,
    pub max_entries: usize,
    pub hits: u64,
    pub misses: u64,
    pub hit_rate: f64,
}

/// Outgoing JSON message from the Rust daemon to the extension.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMessage {
    Status {
        engine_name: String,
        engine_path: String,
        ready: bool,
        threads: u32,
        hash_mb: u32,
        version: String,
        bind: String,
        busy: bool,
        cache: CacheStatsSnapshot,
    },
    EvalUpdate {
        request_id: u64,
        fen: String,
        depth: u32,
        #[serde(skip_serializing_if = "Option::is_none")]
        seldepth: Option<u32>,
        multipv: u8,
        #[serde(skip_serializing_if = "Option::is_none")]
        score_cp: Option<i32>,
        #[serde(skip_serializing_if = "Option::is_none")]
        mate: Option<i32>,
        score_formatted: String,
        pv: Vec<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        nodes: Option<u64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        nps: Option<u64>,
    },
    BestMove {
        request_id: u64,
        fen: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        best_move: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        ponder: Option<String>,
        moves: Vec<AnalyzedMove>,
        depth: u32,
        cache_hit: bool,
        #[serde(default)]
        is_forced: bool,
        elapsed_ms: u64,
    },
    BatchResult {
        request_id: u64,
        ply: usize,
        fen: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        best_move: Option<String>,
        moves: Vec<AnalyzedMove>,
        depth: u32,
        cache_hit: bool,
        skipped: bool,
        #[serde(default)]
        is_forced: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        skip_reason: Option<String>,
    },
    BatchComplete {
        request_id: u64,
        total: usize,
        completed: usize,
        cache_hits: usize,
        skipped: usize,
        cancelled: bool,
        elapsed_ms: u64,
    },
    Pong {
        uptime_ms: u64,
        busy: bool,
        cache: CacheStatsSnapshot,
    },
    CacheStats {
        cache: CacheStatsSnapshot,
    },
    Error {
        #[serde(skip_serializing_if = "Option::is_none")]
        request_id: Option<u64>,
        code: String,
        message: String,
    },
}

impl ServerMessage {
    pub fn error(request_id: Option<u64>, code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::Error {
            request_id,
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn loopback_bind_str(port: u16) -> String {
        format!("{}:{}", Ipv4Addr::LOCALHOST, port)
    }
}

/// Strip CR/LF/NUL control characters so untrusted strings cannot inject extra UCI commands.
pub fn sanitize_uci_value(input: &str, max_len: usize) -> String {
    input
        .chars()
        .filter(|c| !c.is_control())
        .take(max_len)
        .collect::<String>()
        .trim()
        .to_string()
}

/// Format a score already normalized to White's perspective.
pub fn format_eval_white(score_cp: Option<i32>, mate: Option<i32>) -> String {
    if let Some(m) = mate {
        return format!("#{m}");
    }
    if let Some(cp) = score_cp {
        let pawns = cp as f64 / 100.0;
        if cp >= 0 {
            format!("+{pawns:.2}")
        } else {
            format!("{pawns:.2}")
        }
    } else {
        "0.00".to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_analyze_with_camel_case_aliases() {
        let raw = r#"{"type":"analyze","requestId":7,"fen":"8/8/8/8/8/8/8/4K2k w - - 0 1","depth":14,"multiPv":3}"#;
        let msg: ClientMessage = serde_json::from_str(raw).unwrap();
        match msg {
            ClientMessage::Analyze {
                request_id,
                depth,
                multipv,
                ..
            } => {
                assert_eq!(request_id, 7);
                assert_eq!(depth, Some(14));
                assert_eq!(multipv, Some(3));
            }
            _ => panic!("expected Analyze"),
        }
    }

    #[test]
    fn sanitizes_uci_control_chars() {
        assert_eq!(sanitize_uci_value("Default\nquit\r\n", 64), "Defaultquit");
    }

    #[test]
    fn formats_eval_scores() {
        assert_eq!(format_eval_white(Some(125), None), "+1.25");
        assert_eq!(format_eval_white(Some(-45), None), "-0.45");
        assert_eq!(format_eval_white(Some(0), None), "+0.00");
        assert_eq!(format_eval_white(None, Some(3)), "#3");
        assert_eq!(format_eval_white(None, Some(-2)), "#-2");
    }
}
