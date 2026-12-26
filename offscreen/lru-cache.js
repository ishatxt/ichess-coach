// ─── iChess Coach v4 – Reusable In-Memory LRU Position Cache ─────────────────
// Zero-dependency UMD-style helper usable in Offscreen Document, PGN page,
// Web Workers, and Node unit tests.

(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.IchessLRUCache = api.IchessLRUCache;
    root.normalizeFenForCache = api.normalizeFenForCache;
    root.buildEngineCacheKey = api.buildEngineCacheKey;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, () => {
  "use strict";

  // Strip halfmove clock and fullmove counter so transpositions share cache entries.
  function normalizeFenForCache(fen) {
    if (!fen || typeof fen !== "string") return "";
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 2) return parts[0] || "";
    const board = parts[0];
    const turn = parts[1];
    const castling = parts[2] || "-";
    const enPassant = parts[3] || "-";
    return `${board} ${turn} ${castling} ${enPassant}`;
  }

  function buildEngineCacheKey({
    engine = "komodo",
    fen = "",
    depth = 10,
    multiPV = 1,
    personality = "Default",
    elo = 3500,
    coach = "",
    lang = "",
    movesString = "",
  } = {}) {
    if (engine === "torch") {
      const normalized = fen ? normalizeFenForCache(fen) : movesString.trim();
      return `torch|${coach}|${lang}|d${depth}|${normalized}`;
    }
    return `komodo|${normalizeFenForCache(fen)}|d${depth}|mpv${multiPV}|p${personality}|e${elo}`;
  }

  class IchessLRUCache {
    constructor(maxEntries = 2000) {
      this.maxEntries = Math.max(1, Number(maxEntries) || 2000);
      this.map = new Map();
      this.hits = 0;
      this.misses = 0;
    }

    get(key) {
      if (!key || !this.map.has(key)) {
        this.misses += 1;
        return undefined;
      }
      const value = this.map.get(key);
      // Refresh recency (move to most-recently-used end).
      this.map.delete(key);
      this.map.set(key, value);
      this.hits += 1;
      return value;
    }

    set(key, value) {
      if (!key) return;
      if (this.map.has(key)) {
        this.map.delete(key);
      } else if (this.map.size >= this.maxEntries) {
        const oldestKey = this.map.keys().next().value;
        if (oldestKey !== undefined) {
          this.map.delete(oldestKey);
        }
      }
      this.map.set(key, value);
    }

    has(key) {
      return Boolean(key) && this.map.has(key);
    }

    delete(key) {
      return this.map.delete(key);
    }

    clear() {
      this.map.clear();
      this.hits = 0;
      this.misses = 0;
    }

    get size() {
      return this.map.size;
    }

    stats() {
      const total = this.hits + this.misses;
      return {
        size: this.map.size,
        maxEntries: this.maxEntries,
        hits: this.hits,
        misses: this.misses,
        hitRate: total > 0 ? Number((this.hits / total).toFixed(4)) : 0,
      };
    }
  }

  return { IchessLRUCache, normalizeFenForCache, buildEngineCacheKey };
});
