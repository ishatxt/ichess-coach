// ─── iChess Coach v4 – Reusable Parallel Worker Pool for PGN Analysis ──────
// Zero-dependency UMD module usable in `pgn/index.html` and Node unit tests.
// Features:
//   - Pool size: Math.min(4, Math.max(2, (navigator.hardwareConcurrency || 4) - 1))
//   - Shared ply work queue across reusable engine workers
//   - Integrated LRU FEN cache (`IchessLRUCache`) for instant transposition hits
//   - Fast-path skipping for curated opening book positions & forced single-legal-move plies
//   - Live progress reporting (`completed`, `total`, `percent`, `etaMs`, `cacheHits`, `skipped`)
//   - Immediate cancellation (`cancel()`) terminating busy workers cleanly without freezing the UI

(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.IchessWorkerPool = api.IchessWorkerPool;
    root.DEFAULT_OPENING_BOOK_FENS = api.DEFAULT_OPENING_BOOK_FENS;
    root.computeRecommendedPoolSize = api.computeRecommendedPoolSize;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  // Curated common opening book positions (normalized 4-field FEN prefix).
  const DEFAULT_OPENING_BOOK_FENS = new Set([
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -",
    "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -",
    "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq -",
    "rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR b KQkq -",
    "rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq -",
    "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -",
    "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -",
    "rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -",
    "rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -",
    "rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -",
    "rnbqkb1r/pppppppp/5n2/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -",
    "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -",
    "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -",
    "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq -",
    "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq -",
    "r1bqkbnr/pppp1ppp/2n5/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq -",
    "rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -",
    "rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq -",
    "rnbqkb1r/pppppppp/5n2/8/2PP4/8/PP2PPPP/RNBQKBNR b KQkq -",
    "rnbqkb1r/pppppp1p/5np1/8/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -",
    "rnbqkb1r/pppp1ppp/4pn2/8/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -",
  ]);

  function computeRecommendedPoolSize(hwConcurrency) {
    const cores =
      typeof hwConcurrency === "number" && hwConcurrency > 0
        ? hwConcurrency
        : (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 4;
    return Math.min(4, Math.max(2, cores - 1));
  }

  function normalizeFenKey(fen) {
    if (root && typeof root.normalizeFenForCache === "function") {
      return root.normalizeFenForCache(fen);
    }
    if (!fen || typeof fen !== "string") return "";
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 4) return fen.trim();
    return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}`;
  }

  function buildKey(engine, fen, depth, multiPV) {
    if (root && typeof root.buildEngineCacheKey === "function") {
      return root.buildEngineCacheKey({ engine, fen, depth, multiPV });
    }
    return `${engine}|${normalizeFenKey(fen)}|d${depth}|mpv${multiPV}`;
  }

  function parseScoreFromInfo(line, fen) {
    const parts = line.split(/\s+/);
    const scoreIdx = parts.indexOf("score");
    if (scoreIdx === -1 || scoreIdx + 2 >= parts.length) return null;
    const type = parts[scoreIdx + 1];
    let val = parseInt(parts[scoreIdx + 2], 10);
    if (Number.isNaN(val)) return null;
    const sideToMove = (fen && fen.split(" ")[1]) || "w";
    if (sideToMove === "b") val = -val;
    if (type === "mate") return { type: "mate", value: val, display: `#${val}` };
    const pawns = (val / 100).toFixed(2);
    return { type: "cp", value: val, display: val >= 0 ? `+${pawns}` : pawns };
  }

  class IchessWorkerPool {
    constructor(options = {}) {
      this.workerUrl = options.workerUrl || "./engine/torch.js";
      this.poolSize = options.poolSize || computeRecommendedPoolSize();
      this.engineName = options.engineName || "torch";
      this.depth = options.depth || 10;
      this.multiPV = options.multiPV || 1;
      this.timeoutMs = options.timeoutMs || 25000;
      this.bookFens = options.bookFens || DEFAULT_OPENING_BOOK_FENS;
      this.cache =
        options.cache ||
        (root && root.IchessLRUCache ? new root.IchessLRUCache(2000) : null);
      this.createWorker =
        options.createWorker ||
        ((url) => new Worker(url));

      this.workers = []; // Array<{ id, worker, busy, ready, onMsg, onErr }>
      this.queue = [];
      this.running = false;
      this.cancelled = false;
      this.runId = 0;
      this.stats = {
        completed: 0,
        total: 0,
        cacheHits: 0,
        skipped: 0,
        startedAt: 0,
        errors: 0,
      };
    }

    _spawnSlot(slotIndex) {
      const worker = this.createWorker(this.workerUrl);
      const slot = {
        id: slotIndex,
        worker,
        busy: false,
        currentJob: null,
      };

      const onMessage = (event) => {
        const line = event && event.data;
        if (typeof line !== "string" || !slot.currentJob) return;
        const job = slot.currentJob;

        if (job.runId !== this.runId || this.cancelled) return;

        if (line.startsWith("info ") && line.includes(" pv ")) {
          const score = parseScoreFromInfo(line, job.item.fen);
          if (score) job.lastScore = score;
          const parts = line.split(/\s+/);
          const pvIdx = parts.indexOf("pv");
          if (pvIdx !== -1 && pvIdx + 1 < parts.length) {
            job.bestMove = parts[pvIdx + 1];
          }
          return;
        }

        if (line.startsWith("bestmove")) {
          const parts = line.trim().split(/\s+/);
          const bm = parts[1] && parts[1] !== "(none)" ? parts[1] : job.bestMove;
          this._finishSlotJob(slot, {
            index: job.item.index,
            ply: job.item.ply,
            fen: job.item.fen,
            bestMove: bm || null,
            score: job.lastScore || { type: "cp", value: 0, display: "0.00" },
            source: "engine",
            workerId: slot.id,
          });
        }
      };

      const onError = (err) => {
        if (!slot.currentJob) return;
        this.stats.errors += 1;
        this._finishSlotJob(slot, {
          index: slot.currentJob.item.index,
          ply: slot.currentJob.item.ply,
          fen: slot.currentJob.item.fen,
          bestMove: null,
          score: null,
          source: "error",
          error: (err && err.message) || "Worker error",
          workerId: slot.id,
        });
      };

      if (typeof worker.addEventListener === "function") {
        worker.addEventListener("message", onMessage);
        worker.addEventListener("error", onError);
      } else {
        worker.onmessage = onMessage;
        worker.onerror = onError;
      }

      if (typeof worker.postMessage === "function") {
        worker.postMessage("uci");
        worker.postMessage(`setoption name MultiPV value ${this.multiPV}`);
      }
      return slot;
    }

    _ensureWorkers(targetCount) {
      const needed = Math.min(this.poolSize, Math.max(1, targetCount));
      while (this.workers.length < needed) {
        this.workers.push(this._spawnSlot(this.workers.length));
      }
    }

    _finishSlotJob(slot, result) {
      const job = slot.currentJob;
      if (!job) return;
      if (job.timeoutId) clearTimeout(job.timeoutId);
      slot.currentJob = null;
      slot.busy = false;

      if (result.source === "engine" && result.bestMove && this.cache) {
        this.cache.set(job.cacheKey, {
          bestMove: result.bestMove,
          score: result.score,
        });
      }

      job.resolve(result);
    }

    _emitProgress(onProgress, activeCount) {
      if (typeof onProgress !== "function") return;
      const { completed, total, cacheHits, skipped, startedAt, errors } = this.stats;
      const elapsedMs = Math.max(1, Date.now() - startedAt);
      const computedCount = Math.max(0, completed - cacheHits - skipped);
      const remaining = Math.max(0, total - completed);
      const avgPerComputedMs = computedCount > 0 ? elapsedMs / computedCount : 0;
      const etaMs = remaining > 0 ? Math.round(remaining * avgPerComputedMs) : 0;

      onProgress({
        completed,
        total,
        percent: total > 0 ? Math.round((completed / total) * 100) : 100,
        cacheHits,
        skipped,
        errors,
        etaMs,
        elapsedMs,
        activeWorkers: activeCount,
        workerCount: this.poolSize,
        cancelled: this.cancelled,
      });
    }

    async analyzePositions(positions, options = {}) {
      if (this.running) {
        this.cancel();
      }
      const list = Array.isArray(positions) ? positions : [];
      const depth = options.depth || this.depth;
      const multiPV = options.multiPV || this.multiPV;
      const onProgress = options.onProgress;
      const skipBook = options.skipBook !== false;
      const skipForced = options.skipForced !== false;

      this.runId += 1;
      const myRunId = this.runId;
      this.running = true;
      this.cancelled = false;

      const results = new Array(list.length);
      const workItems = [];

      this.stats = {
        completed: 0,
        total: list.length,
        cacheHits: 0,
        skipped: 0,
        startedAt: Date.now(),
        errors: 0,
      };

      // Phase 1: Instant fast-path resolution (LRU cache, opening book, forced moves).
      for (let i = 0; i < list.length; i += 1) {
        const raw = list[i];
        const item = typeof raw === "string" ? { fen: raw, ply: i } : { ...raw, ply: raw.ply ?? i };
        item.index = i;
        const normFen = normalizeFenKey(item.fen);

        if (skipForced && item.legalMoveCount === 1) {
          results[i] = {
            index: i,
            ply: item.ply,
            fen: item.fen,
            bestMove: item.forcedMove || null,
            score: { type: "cp", value: 0, display: "0.00" },
            source: "forced",
            skippedReason: "forced-single-move",
          };
          this.stats.completed += 1;
          this.stats.skipped += 1;
          continue;
        }

        if (skipBook && this.bookFens.has(normFen)) {
          results[i] = {
            index: i,
            ply: item.ply,
            fen: item.fen,
            bestMove: null,
            score: { type: "book", value: 0, display: "book" },
            source: "book",
            skippedReason: "opening-book",
          };
          this.stats.completed += 1;
          this.stats.skipped += 1;
          continue;
        }

        const cacheKey = buildKey(this.engineName, item.fen, depth, multiPV);
        const cached = this.cache ? this.cache.get(cacheKey) : undefined;
        if (cached) {
          results[i] = {
            index: i,
            ply: item.ply,
            fen: item.fen,
            bestMove: cached.bestMove,
            score: cached.score,
            source: "cache",
          };
          this.stats.completed += 1;
          this.stats.cacheHits += 1;
          continue;
        }

        workItems.push({ item, cacheKey });
      }

      this._emitProgress(onProgress, 0);

      if (workItems.length === 0 || this.cancelled || myRunId !== this.runId) {
        this.running = false;
        return {
          results,
          stats: { ...this.stats, elapsedMs: Date.now() - this.stats.startedAt },
          cancelled: this.cancelled,
        };
      }

      // Phase 2: Dispatch remaining plies across parallel worker pool.
      this.queue = workItems.slice();
      this._ensureWorkers(Math.min(this.poolSize, workItems.length));

      const pumpWorker = async (slot) => {
        while (!this.cancelled && myRunId === this.runId && this.queue.length > 0) {
          const next = this.queue.shift();
          if (!next) break;
          slot.busy = true;

          const res = await new Promise((resolve) => {
            const timeoutId = setTimeout(() => {
              this.stats.errors += 1;
              this._finishSlotJob(slot, {
                index: next.item.index,
                ply: next.item.ply,
                fen: next.item.fen,
                bestMove: null,
                score: null,
                source: "timeout",
                workerId: slot.id,
              });
            }, this.timeoutMs);

            slot.currentJob = {
              runId: myRunId,
              item: next.item,
              cacheKey: next.cacheKey,
              lastScore: null,
              bestMove: null,
              timeoutId,
              resolve,
            };

            try {
              slot.worker.postMessage(`position fen ${next.item.fen}`);
              slot.worker.postMessage(`go depth ${depth}`);
            } catch (err) {
              this.stats.errors += 1;
              this._finishSlotJob(slot, {
                index: next.item.index,
                ply: next.item.ply,
                fen: next.item.fen,
                bestMove: null,
                score: null,
                source: "error",
                error: (err && err.message) || "postMessage failed",
                workerId: slot.id,
              });
            }
          });

          if (myRunId !== this.runId || this.cancelled) break;
          results[res.index] = res;
          this.stats.completed += 1;
          const activeCount = this.workers.reduce((sum, s) => sum + (s.busy ? 1 : 0), 0);
          this._emitProgress(onProgress, activeCount);
        }
      };

      const activeSlots = this.workers.slice(0, Math.min(this.poolSize, workItems.length));
      await Promise.all(activeSlots.map((slot) => pumpWorker(slot)));

      if (myRunId === this.runId) {
        this.running = false;
      }

      return {
        results,
        stats: { ...this.stats, elapsedMs: Date.now() - this.stats.startedAt },
        cancelled: this.cancelled,
      };
    }

    cancel() {
      this.cancelled = true;
      this.runId += 1;
      this.queue.length = 0;

      // Immediately terminate busy workers so heavy searches stop instantly.
      for (let i = 0; i < this.workers.length; i += 1) {
        const slot = this.workers[i];
        if (!slot) continue;
        if (slot.currentJob) {
          const job = slot.currentJob;
          if (job.timeoutId) clearTimeout(job.timeoutId);
          slot.currentJob = null;
          slot.busy = false;
          job.resolve({
            index: job.item.index,
            ply: job.item.ply,
            fen: job.item.fen,
            bestMove: null,
            score: null,
            source: "cancelled",
          });
          try {
            if (typeof slot.worker.postMessage === "function") {
              slot.worker.postMessage("stop");
            }
            if (typeof slot.worker.terminate === "function") {
              slot.worker.terminate();
            }
          } catch (_) {}
          this.workers[i] = null;
        }
      }
      this.workers = this.workers.filter(Boolean);
      this.running = false;
      return { cancelled: true };
    }

    dispose() {
      this.cancel();
      for (const slot of this.workers) {
        try {
          if (typeof slot.worker.terminate === "function") {
            slot.worker.terminate();
          }
        } catch (_) {}
      }
      this.workers = [];
    }
  }

  return {
    IchessWorkerPool,
    DEFAULT_OPENING_BOOK_FENS,
    computeRecommendedPoolSize,
  };
});
