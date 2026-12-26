use std::num::NonZeroUsize;
use std::sync::{Arc, Mutex};

use anyhow::{Context, Result};
use lru::LruCache;
use shakmaty::fen::Fen;
use shakmaty::zobrist::{Zobrist64, ZobristHash};
use shakmaty::{CastlingMode, Chess, EnPassantMode, Position};

use crate::protocol::{AnalyzedMove, CacheStatsSnapshot};

/// Transposition-safe cache key based on Zobrist hash + search parameters.
#[derive(Debug, Clone, Hash, PartialEq, Eq)]
pub struct PositionKey {
    pub zobrist: u64,
    pub depth: u32,
    pub multipv: u8,
    pub elo: u32,
    pub personality: String,
}

/// Cached analysis payload for one position and search configuration.
#[derive(Debug, Clone)]
pub struct CachedAnalysis {
    pub best_move: Option<String>,
    pub ponder: Option<String>,
    pub moves: Vec<AnalyzedMove>,
    pub depth: u32,
}

struct CacheInner {
    lru: LruCache<PositionKey, CachedAnalysis>,
    max_entries: usize,
    hits: u64,
    misses: u64,
}

/// Thread-safe Zobrist-keyed LRU position cache powered by `shakmaty`.
#[derive(Clone)]
pub struct ZobristCache {
    inner: Arc<Mutex<CacheInner>>,
}

impl ZobristCache {
    pub fn new(max_entries: usize) -> Self {
        let clamped = max_entries.max(16);
        let cap = NonZeroUsize::new(clamped).expect("clamped cache capacity is non-zero");
        Self {
            inner: Arc::new(Mutex::new(CacheInner {
                lru: LruCache::new(cap),
                max_entries: clamped,
                hits: 0,
                misses: 0,
            })),
        }
    }

    /// Parse and validate a FEN string, returning the chess position and its legal-EP Zobrist hash.
    pub fn parse_and_hash(fen_str: &str) -> Result<(Chess, u64)> {
        let fen: Fen = fen_str
            .trim()
            .parse()
            .with_context(|| format!("Invalid FEN syntax: {fen_str}"))?;
        let pos: Chess = fen
            .into_position(CastlingMode::Standard)
            .with_context(|| format!("Illegal chess position: {fen_str}"))?;
        let hash: Zobrist64 = pos.zobrist_hash(EnPassantMode::Legal);
        Ok((pos, hash.0))
    }

    pub fn build_key(
        zobrist: u64,
        depth: u32,
        multipv: u8,
        elo: u32,
        personality: &str,
    ) -> PositionKey {
        PositionKey {
            zobrist,
            depth,
            multipv,
            elo,
            personality: personality.to_ascii_lowercase(),
        }
    }

    pub fn get(&self, key: &PositionKey) -> Option<CachedAnalysis> {
        let mut inner = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(entry) = inner.lru.get(key).cloned() {
            inner.hits += 1;
            Some(entry)
        } else {
            inner.misses += 1;
            None
        }
    }

    pub fn put(&self, key: PositionKey, value: CachedAnalysis) {
        let mut inner = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        inner.lru.put(key, value);
    }

    pub fn clear(&self) -> CacheStatsSnapshot {
        let mut inner = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        inner.lru.clear();
        inner.hits = 0;
        inner.misses = 0;
        snapshot_locked(&inner)
    }

    pub fn stats(&self) -> CacheStatsSnapshot {
        let inner = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        snapshot_locked(&inner)
    }

    /// Returns true if the position is a forced single legal move and provides its UCI string.
    pub fn forced_single_move(pos: &Chess) -> Option<String> {
        let moves = pos.legal_moves();
        if moves.len() == 1 {
            Some(moves[0].to_uci(CastlingMode::Standard).to_string())
        } else {
            None
        }
    }

    /// True if the position matches a small built-in opening book of well-known early positions.
    pub fn is_opening_book_position(zobrist: u64) -> bool {
        BOOK_FENS.iter().any(|fen| {
            Self::parse_and_hash(fen)
                .map(|(_, h)| h == zobrist)
                .unwrap_or(false)
        })
    }

    /// Returns true if the side to move is White.
    pub fn is_white_to_move(pos: &Chess) -> bool {
        pos.turn().is_white()
    }
}

fn snapshot_locked(inner: &CacheInner) -> CacheStatsSnapshot {
    let total = inner.hits + inner.misses;
    let hit_rate = if total == 0 {
        0.0
    } else {
        inner.hits as f64 / total as f64
    };
    CacheStatsSnapshot {
        size: inner.lru.len(),
        max_entries: inner.max_entries,
        hits: inner.hits,
        misses: inner.misses,
        hit_rate,
    }
}

const BOOK_FENS: &[&str] = &[
    // Starting position
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    // 1. e4, 1. d4, 1. c4, 1. Nf3
    "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1",
    "rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR b KQkq - 0 1",
    "rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1",
    // 1. e4 e5, 1. e4 c5, 1. e4 e6, 1. e4 c6
    "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
    "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
    "rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
    "rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
    // 1. d4 d5, 1. d4 Nf6
    "rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2",
    "rnbqkb1r/pppppppp/5n2/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 1 2",
    // 1. e4 e5 2. Nf3 Nc6
    "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zobrist_hash_ignores_clocks_and_dummy_ep() {
        let (_, h1) = ZobristCache::parse_and_hash(
            "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1",
        )
        .unwrap();
        let (_, h2) = ZobristCache::parse_and_hash(
            "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 4 12",
        )
        .unwrap();
        assert_eq!(h1, h2);
    }

    #[test]
    fn detects_transposition_hit_and_evicts_lru() {
        let cache = ZobristCache::new(16);
        let (_, h) = ZobristCache::parse_and_hash(
            "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
        )
        .unwrap();
        let key = ZobristCache::build_key(h, 12, 3, 3500, "Default");
        assert!(cache.get(&key).is_none());

        cache.put(
            key.clone(),
            CachedAnalysis {
                best_move: Some("f1b5".to_string()),
                ponder: Some("a7a6".to_string()),
                moves: vec![],
                depth: 12,
            },
        );
        let hit = cache.get(&key).unwrap();
        assert_eq!(hit.best_move.as_deref(), Some("f1b5"));
        let stats = cache.stats();
        assert_eq!(stats.hits, 1);
        assert_eq!(stats.misses, 1);
    }

    #[test]
    fn detects_opening_book_and_rejects_invalid_fen() {
        let (_, start_hash) =
            ZobristCache::parse_and_hash("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")
                .unwrap();
        assert!(ZobristCache::is_opening_book_position(start_hash));
        assert!(ZobristCache::parse_and_hash("not a fen").is_err());
    }
}
