// ─── iChess Coach – Optional Native Rust Engine Daemon Client ──────────────
// Reusable zero-dependency UMD WebSocket client shared by offscreen/offscreen.js
// and pgn/pool-ui.js. Connects strictly to loopback ws(s)://127.0.0.1|localhost|[::1]
// and fails cleanly so callers silently fall back to offscreen WASM engines.

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.IchessDaemonClient = api.IchessDaemonClient;
    root.validateLoopbackDaemonUrl = api.validateLoopbackDaemonUrl;
    root.DEFAULT_DAEMON_CONFIG = api.DEFAULT_DAEMON_CONFIG;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, () => {
  "use strict";

  const DEFAULT_DAEMON_CONFIG = Object.freeze({
    engineBackend: "auto", // "auto" | "native" | "wasm" (legacy "daemon" accepted)
    daemonUrl: "ws://127.0.0.1:27182",
    daemonThreads: 0, // 0 = auto (cores - 1, min 1)
    daemonHashMb: 256,
  });

  const ALLOWED_BACKENDS = new Set(["auto", "native", "daemon", "wasm"]);
  const ALLOWED_LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

  const CONNECT_TIMEOUT_MS = 1200;
  const PING_TIMEOUT_MS = 2500;
  const RECONNECT_BACKOFF_MS = [2000, 5000, 15000, 30000];
  const DEFAULT_REQUEST_TIMEOUT_MS = 45000;

  function validateLoopbackDaemonUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") {
      return { ok: false, url: null, error: "Daemon URL is required" };
    }
    const trimmed = rawUrl.trim();
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch (_) {
      return { ok: false, url: null, error: "Invalid WebSocket URL" };
    }
    if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
      return { ok: false, url: null, error: "URL must use ws:// or wss://" };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, url: null, error: "Credentials in daemon URL are not allowed" };
    }
    if (parsed.search || parsed.hash) {
      return { ok: false, url: null, error: "Query strings and fragments are not allowed" };
    }
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_LOOPBACK_HOSTS.has(host)) {
      return {
        ok: false,
        url: null,
        error: "Only loopback addresses (127.0.0.1, localhost, [::1]) are permitted",
      };
    }
    const portNum = parsed.port ? Number(parsed.port) : 27182;
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return { ok: false, url: null, error: "Port must be between 1 and 65535" };
    }
    const normalizedHost = host === "::1" ? "[::1]" : host;
    const normalizedPath = parsed.pathname === "/" ? "" : parsed.pathname;
    return {
      ok: true,
      url: `${parsed.protocol}//${normalizedHost}:${portNum}${normalizedPath}`,
      error: null,
    };
  }

  function normalizeBackend(val) {
    if (val === "daemon") return "native";
    if (ALLOWED_BACKENDS.has(val)) return val;
    return "auto";
  }

  function normalizeDaemonConfig(input = {}, base = DEFAULT_DAEMON_CONFIG) {
    const rawBackend =
      input.engineBackend !== undefined ? input.engineBackend : base.engineBackend;
    const backend = normalizeBackend(rawBackend);

    const candidateUrl =
      input.daemonUrl !== undefined ? input.daemonUrl : base.daemonUrl;
    const validated = validateLoopbackDaemonUrl(candidateUrl);

    const threadsRaw = Number(
      input.daemonThreads !== undefined ? input.daemonThreads : base.daemonThreads,
    );
    const daemonThreads = Number.isFinite(threadsRaw)
      ? Math.max(0, Math.min(256, Math.round(threadsRaw)))
      : 0;

    const hashRaw = Number(
      input.daemonHashMb !== undefined ? input.daemonHashMb : base.daemonHashMb,
    );
    const daemonHashMb = Number.isFinite(hashRaw)
      ? Math.max(16, Math.min(8192, Math.round(hashRaw)))
      : 256;

    return {
      engineBackend: backend,
      daemonUrl: validated.ok ? validated.url : DEFAULT_DAEMON_CONFIG.daemonUrl,
      urlValid: validated.ok,
      urlError: validated.error,
      daemonThreads,
      daemonHashMb,
    };
  }

  class IchessDaemonClient {
    constructor(options = {}) {
      this._WebSocketCtor = options.WebSocket || globalThis.WebSocket;
      this._config = normalizeDaemonConfig(options.config || DEFAULT_DAEMON_CONFIG);
      this._connectTimeoutMs = options.connectTimeoutMs || CONNECT_TIMEOUT_MS;
      this._autoReconnect = options.autoReconnect !== false;
      this._ws = null;
      this._state = "disconnected"; // "disconnected" | "connecting" | "connected" | "disabled"
      this._connectPromise = null;
      this._reconnectTimer = null;
      this._reconnectAttempts = 0;
      this._nextReqId = 1;
      this._activeAnalyze = null;
      this._activeBatch = null;
      this._pendingPings = new Map();
      this._pendingCacheOps = new Map();
      this._serverStatus = null;
      this._lastError = null;
      this._lastProbeAt = 0;
      this._statusListeners = new Set();

      if (this._config.engineBackend === "wasm") {
        this._state = "disabled";
      }
    }

    onStatusChange(fn) {
      if (typeof fn === "function") this._statusListeners.add(fn);
      return () => this._statusListeners.delete(fn);
    }

    _emitStatus() {
      const snap = this.getStatus();
      for (const fn of this._statusListeners) {
        try {
          fn(snap);
        } catch (_) {}
      }
    }

    getConfig() {
      return {
        engineBackend: this._config.engineBackend,
        daemonUrl: this._config.daemonUrl,
        daemonThreads: this._config.daemonThreads,
        daemonHashMb: this._config.daemonHashMb,
      };
    }

    getStatus() {
      return {
        state: this._state,
        connected: this._state === "connected" && Boolean(this._ws && this._ws.readyState === 1),
        backend: this._config.engineBackend,
        url: this._config.daemonUrl,
        urlValid: this._config.urlValid,
        urlError: this._config.urlError,
        threads: this._serverStatus ? this._serverStatus.threads : this._config.daemonThreads,
        hashMb: this._serverStatus ? this._serverStatus.hash_mb : this._config.daemonHashMb,
        engineName: this._serverStatus ? this._serverStatus.engine_name : null,
        version: this._serverStatus ? this._serverStatus.version : null,
        busy: Boolean(this._serverStatus && this._serverStatus.busy),
        cache: this._serverStatus ? this._serverStatus.cache : null,
        lastError: this._lastError,
        lastProbeAt: this._lastProbeAt,
      };
    }

    isConnected() {
      return this._state === "connected" && Boolean(this._ws && this._ws.readyState === 1);
    }

    shouldTryDaemon() {
      return this._config.engineBackend !== "wasm" && this._config.urlValid;
    }

    updateConfig(partial = {}) {
      const prevUrl = this._config.daemonUrl;
      const prevBackend = this._config.engineBackend;
      const prevThreads = this._config.daemonThreads;
      const prevHash = this._config.daemonHashMb;

      this._config = normalizeDaemonConfig(partial, this._config);

      if (this._config.engineBackend === "wasm") {
        this._clearReconnect();
        this.disconnect("disabled");
        this._state = "disabled";
        this._lastError = null;
        this._emitStatus();
        return this.getStatus();
      }

      if (this._state === "disabled") {
        this._state = "disconnected";
      }

      if (!this._config.urlValid) {
        this._clearReconnect();
        this.disconnect("disconnected");
        this._lastError = this._config.urlError;
        this._emitStatus();
        return this.getStatus();
      }

      if (prevUrl !== this._config.daemonUrl) {
        this._clearReconnect();
        this._reconnectAttempts = 0;
        this.disconnect("disconnected");
      } else if (
        this.isConnected() &&
        (prevThreads !== this._config.daemonThreads || prevHash !== this._config.daemonHashMb)
      ) {
        this._send({
          type: "configure",
          threads: this._config.daemonThreads,
          hash_mb: this._config.daemonHashMb,
        });
      } else if (prevBackend === "wasm" && this._config.engineBackend !== "wasm") {
        this._reconnectAttempts = 0;
      }

      this._emitStatus();
      return this.getStatus();
    }

    _clearReconnect() {
      if (this._reconnectTimer) {
        clearTimeout(this._reconnectTimer);
        this._reconnectTimer = null;
      }
    }

    _scheduleReconnect() {
      if (!this._autoReconnect || !this.shouldTryDaemon() || this._reconnectTimer) return;
      const idx = Math.min(this._reconnectAttempts, RECONNECT_BACKOFF_MS.length - 1);
      const delay = RECONNECT_BACKOFF_MS[idx];
      this._reconnectAttempts += 1;
      this._reconnectTimer = setTimeout(() => {
        this._reconnectTimer = null;
        if (this.shouldTryDaemon() && !this.isConnected()) {
          this.connect().catch(() => {});
        }
      }, delay);
    }

    _failInFlight(reason) {
      const err = new Error(reason || "Daemon disconnected");
      err.code = "DAEMON_DISCONNECTED";

      if (this._activeAnalyze && !this._activeAnalyze.settled) {
        const job = this._activeAnalyze;
        job.settled = true;
        clearTimeout(job.timeoutId);
        this._activeAnalyze = null;
        job.reject(err);
      }

      if (this._activeBatch && !this._activeBatch.settled) {
        const batch = this._activeBatch;
        batch.settled = true;
        clearTimeout(batch.timeoutId);
        this._activeBatch = null;
        batch.reject(err);
      }

      for (const [, p] of this._pendingPings) {
        clearTimeout(p.timeoutId);
        p.reject(err);
      }
      this._pendingPings.clear();

      for (const [, c] of this._pendingCacheOps) {
        clearTimeout(c.timeoutId);
        c.reject(err);
      }
      this._pendingCacheOps.clear();
    }

    disconnect(nextState = "disconnected") {
      this._clearReconnect();
      const ws = this._ws;
      this._ws = null;
      this._connectPromise = null;
      this._serverStatus = null;
      this._state = nextState;
      if (ws) {
        try {
          ws.onopen = null;
          ws.onmessage = null;
          ws.onerror = null;
          ws.onclose = null;
          ws.close();
        } catch (_) {}
      }
      this._failInFlight("Daemon disconnected");
      this._emitStatus();
    }

    connect({ force = false } = {}) {
      if (!this.shouldTryDaemon()) {
        return Promise.reject(
          Object.assign(new Error(this._config.urlError || "Daemon backend disabled"), {
            code: "DAEMON_DISABLED",
          }),
        );
      }
      if (this.isConnected()) {
        return Promise.resolve(this.getStatus());
      }
      if (this._connectPromise && !force) {
        return this._connectPromise;
      }
      if (typeof this._WebSocketCtor !== "function") {
        this._lastError = "WebSocket API unavailable";
        this._state = "disconnected";
        this._emitStatus();
        return Promise.reject(new Error(this._lastError));
      }

      this._clearReconnect();
      this._state = "connecting";
      this._lastProbeAt = Date.now();
      this._emitStatus();

      const targetUrl = this._config.daemonUrl;
      const promise = new Promise((resolve, reject) => {
        let settled = false;
        let ws;

        const finishReject = (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (this._ws === ws) this._ws = null;
          if (this._connectPromise === promise) this._connectPromise = null;
          this._state = this._config.engineBackend === "wasm" ? "disabled" : "disconnected";
          this._serverStatus = null;
          this._lastError = (err && err.message) || "Daemon unavailable";
          this._emitStatus();
          this._scheduleReconnect();
          reject(err instanceof Error ? err : new Error(this._lastError));
        };

        const timer = setTimeout(() => {
          try {
            if (ws) ws.close();
          } catch (_) {}
          finishReject(
            Object.assign(new Error("Daemon connection timed out"), {
              code: "DAEMON_TIMEOUT",
            }),
          );
        }, this._connectTimeoutMs);

        try {
          ws = new this._WebSocketCtor(targetUrl);
        } catch (err) {
          finishReject(err);
          return;
        }
        this._ws = ws;

        ws.onopen = () => {
          if (this._ws !== ws || settled) return;
          settled = true;
          clearTimeout(timer);
          this._connectPromise = null;
          this._state = "connected";
          this._reconnectAttempts = 0;
          this._lastError = null;
          // Push user thread/hash preferences immediately on connect.
          this._send({
            type: "configure",
            threads: this._config.daemonThreads,
            hash_mb: this._config.daemonHashMb,
          });
          this._emitStatus();
          resolve(this.getStatus());
        };

        ws.onmessage = (event) => {
          if (this._ws !== ws) return;
          this._handleMessage(event && event.data);
        };

        ws.onerror = () => {
          if (!settled) {
            finishReject(
              Object.assign(new Error("Native daemon not reachable"), {
                code: "DAEMON_UNREACHABLE",
              }),
            );
          }
        };

        ws.onclose = () => {
          if (this._ws !== ws) return;
          if (!settled) {
            finishReject(
              Object.assign(new Error("Daemon closed during handshake"), {
                code: "DAEMON_CLOSED",
              }),
            );
            return;
          }
          this._ws = null;
          this._connectPromise = null;
          this._serverStatus = null;
          this._state = this._config.engineBackend === "wasm" ? "disabled" : "disconnected";
          this._lastError = "Daemon disconnected";
          this._failInFlight("Daemon disconnected mid-analysis");
          this._emitStatus();
          this._scheduleReconnect();
        };
      });

      this._connectPromise = promise;
      return promise;
    }

    _send(payload) {
      if (!this._ws || this._ws.readyState !== 1) return false;
      try {
        this._ws.send(JSON.stringify(payload));
        return true;
      } catch (_) {
        return false;
      }
    }

    _handleMessage(raw) {
      if (typeof raw !== "string") return;
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch (_) {
        return;
      }
      if (!msg || typeof msg !== "object") return;

      switch (msg.type) {
        case "status":
          this._serverStatus = msg;
          this._emitStatus();
          break;

        case "pong": {
          if (this._serverStatus && msg.cache) {
            this._serverStatus = { ...this._serverStatus, busy: msg.busy, cache: msg.cache };
          }
          for (const [id, p] of this._pendingPings) {
            clearTimeout(p.timeoutId);
            this._pendingPings.delete(id);
            p.resolve(msg);
          }
          break;
        }

        case "cache_stats": {
          if (this._serverStatus && msg.cache) {
            this._serverStatus = { ...this._serverStatus, cache: msg.cache };
          }
          for (const [id, c] of this._pendingCacheOps) {
            clearTimeout(c.timeoutId);
            this._pendingCacheOps.delete(id);
            c.resolve(msg.cache);
          }
          break;
        }

        case "eval_update": {
          const job = this._activeAnalyze;
          if (!job || job.settled || job.requestId !== msg.request_id) return;
          if (typeof job.onUpdate === "function") {
            try {
              job.onUpdate(msg);
            } catch (_) {}
          }
          break;
        }

        case "best_move": {
          const job = this._activeAnalyze;
          if (!job || job.settled || job.requestId !== msg.request_id) return;
          job.settled = true;
          clearTimeout(job.timeoutId);
          this._activeAnalyze = null;
          job.resolve({
            moves: Array.isArray(msg.moves) ? msg.moves : [],
            bestMove: msg.best_move || null,
            ponder: msg.ponder || null,
            depth: msg.depth || 0,
            cacheHit: Boolean(msg.cache_hit),
            isForced: Boolean(msg.is_forced),
            elapsedMs: msg.elapsed_ms || 0,
            backend: "daemon",
            engineName: (this._serverStatus && this._serverStatus.engine_name) || "Native Engine",
            requestId: msg.request_id,
          });
          break;
        }

        case "batch_result": {
          const batch = this._activeBatch;
          if (!batch || batch.settled || batch.requestId !== msg.request_id) return;
          batch.results.push(msg);
          batch.completed += 1;
          if (msg.cache_hit) batch.cacheHits += 1;
          if (msg.skipped) batch.skipped += 1;
          if (typeof batch.onProgress === "function") {
            const elapsedMs = Date.now() - batch.startedAt;
            const remaining = Math.max(0, batch.total - batch.completed);
            const avgMs = batch.completed > 0 ? elapsedMs / batch.completed : 0;
            try {
              batch.onProgress({
                completed: batch.completed,
                total: batch.total,
                percent: batch.total > 0 ? Math.round((batch.completed / batch.total) * 100) : 100,
                cacheHits: batch.cacheHits,
                skipped: batch.skipped,
                etaMs: remaining * avgMs,
                lastResult: msg,
              });
            } catch (_) {}
          }
          break;
        }

        case "batch_complete": {
          const batch = this._activeBatch;
          if (!batch || batch.settled || batch.requestId !== msg.request_id) return;
          batch.settled = true;
          clearTimeout(batch.timeoutId);
          this._activeBatch = null;
          batch.resolve({
            cancelled: Boolean(msg.cancelled),
            backend: "daemon",
            engineName: (this._serverStatus && this._serverStatus.engine_name) || "Native Engine",
            results: batch.results,
            stats: {
              total: msg.total ?? batch.total,
              completed: msg.completed ?? batch.completed,
              cacheHits: msg.cache_hits ?? batch.cacheHits,
              skipped: msg.skipped ?? batch.skipped,
              elapsedMs: msg.elapsed_ms ?? Date.now() - batch.startedAt,
            },
          });
          break;
        }

        case "error": {
          const err = new Error(msg.message || "Daemon engine error");
          err.code = msg.code || "DAEMON_ERROR";
          if (
            this._activeAnalyze &&
            !this._activeAnalyze.settled &&
            (msg.request_id === undefined ||
              msg.request_id === null ||
              msg.request_id === this._activeAnalyze.requestId)
          ) {
            const job = this._activeAnalyze;
            job.settled = true;
            clearTimeout(job.timeoutId);
            this._activeAnalyze = null;
            job.reject(err);
          } else if (
            this._activeBatch &&
            !this._activeBatch.settled &&
            (msg.request_id === undefined ||
              msg.request_id === null ||
              msg.request_id === this._activeBatch.requestId)
          ) {
            const batch = this._activeBatch;
            batch.settled = true;
            clearTimeout(batch.timeoutId);
            this._activeBatch = null;
            batch.reject(err);
          }
          break;
        }
      }
    }

    stop(requestId = null) {
      if (this._activeAnalyze && !this._activeAnalyze.settled) {
        if (requestId === null || this._activeAnalyze.requestId === requestId) {
          const job = this._activeAnalyze;
          job.settled = true;
          clearTimeout(job.timeoutId);
          this._activeAnalyze = null;
          job.resolve({ superseded: true, cancelled: true, moves: [], backend: "daemon" });
        }
      }
      if (this.isConnected()) {
        this._send(
          requestId !== null ? { type: "stop", request_id: requestId } : { type: "stop" },
        );
      }
    }

    cancelBatch() {
      if (!this._activeBatch || this._activeBatch.settled) return false;
      const reqId = this._activeBatch.requestId;
      if (this.isConnected()) {
        this._send({ type: "stop", request_id: reqId });
      }
      return true;
    }

    async analyze(opts = {}) {
      const {
        fen,
        depth = 12,
        multipv = 3,
        movetimeMs,
        elo,
        personality,
        side = "white",
        onUpdate,
        timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
      } = opts;

      if (!fen || typeof fen !== "string") {
        throw new Error("Missing FEN for daemon analysis");
      }

      if (!this.isConnected()) {
        await this.connect();
      }
      if (!this.isConnected()) {
        throw Object.assign(new Error("Daemon unavailable"), { code: "DAEMON_UNREACHABLE" });
      }

      // Cancel previous active analyze cleanly and bump monotonic requestId.
      if (this._activeAnalyze && !this._activeAnalyze.settled) {
        this.stop(this._activeAnalyze.requestId);
      }

      const requestId = this._nextReqId++;
      return new Promise((resolve, reject) => {
        const job = {
          requestId,
          onUpdate,
          settled: false,
          resolve,
          reject,
          timeoutId: setTimeout(() => {
            if (job.settled) return;
            job.settled = true;
            if (this._activeAnalyze === job) this._activeAnalyze = null;
            this.stop(requestId);
            reject(Object.assign(new Error("Daemon analysis timed out"), { code: "DAEMON_TIMEOUT" }));
          }, timeoutMs),
        };
        this._activeAnalyze = job;

        const payload = {
          type: "analyze",
          request_id: requestId,
          fen,
          depth,
          multipv,
          side,
        };
        if (movetimeMs) payload.movetime_ms = movetimeMs;
        if (elo) payload.elo = elo;
        if (personality) payload.personality = personality;

        if (!this._send(payload)) {
          job.settled = true;
          clearTimeout(job.timeoutId);
          this._activeAnalyze = null;
          reject(Object.assign(new Error("Failed to send to daemon"), { code: "DAEMON_DISCONNECTED" }));
        }
      });
    }

    async batchAnalyze(positions, opts = {}) {
      const {
        depth = 12,
        multipv = 1,
        movetimeMs,
        skipBook = true,
        onProgress,
        timeoutMs = 300000,
      } = opts;

      if (!Array.isArray(positions) || positions.length === 0) {
        return {
          cancelled: false,
          backend: "daemon",
          results: [],
          stats: { total: 0, completed: 0, cacheHits: 0, skipped: 0, elapsedMs: 0 },
        };
      }

      if (!this.isConnected()) {
        await this.connect();
      }
      if (!this.isConnected()) {
        throw Object.assign(new Error("Daemon unavailable"), { code: "DAEMON_UNREACHABLE" });
      }

      if (this._activeBatch && !this._activeBatch.settled) {
        this.cancelBatch();
      }

      const requestId = this._nextReqId++;
      return new Promise((resolve, reject) => {
        const batch = {
          requestId,
          total: positions.length,
          completed: 0,
          cacheHits: 0,
          skipped: 0,
          results: [],
          startedAt: Date.now(),
          onProgress,
          settled: false,
          resolve,
          reject,
          timeoutId: setTimeout(() => {
            if (batch.settled) return;
            batch.settled = true;
            if (this._activeBatch === batch) this._activeBatch = null;
            this._send({ type: "stop", request_id: requestId });
            reject(Object.assign(new Error("Daemon batch timed out"), { code: "DAEMON_TIMEOUT" }));
          }, timeoutMs),
        };
        this._activeBatch = batch;

        const payload = {
          type: "batch_analyze",
          request_id: requestId,
          positions: positions.map((p, idx) => ({
            ply: p.ply !== undefined ? p.ply : idx,
            fen: p.fen,
            legal_move_count: p.legalMoveCount,
            forced_move: p.forcedMove || null,
          })),
          depth,
          multipv,
          skip_book: Boolean(skipBook),
        };
        if (movetimeMs) payload.movetime_ms = movetimeMs;

        if (!this._send(payload)) {
          batch.settled = true;
          clearTimeout(batch.timeoutId);
          this._activeBatch = null;
          reject(Object.assign(new Error("Failed to send batch to daemon"), { code: "DAEMON_DISCONNECTED" }));
        }
      });
    }

    async ping() {
      if (!this.isConnected()) {
        await this.connect({ force: true });
      }
      return new Promise((resolve, reject) => {
        const id = this._nextReqId++;
        const timeoutId = setTimeout(() => {
          this._pendingPings.delete(id);
          reject(new Error("Daemon ping timed out"));
        }, PING_TIMEOUT_MS);
        this._pendingPings.set(id, { resolve, reject, timeoutId });
        if (!this._send({ type: "ping" })) {
          clearTimeout(timeoutId);
          this._pendingPings.delete(id);
          reject(new Error("Failed to ping daemon"));
        }
      });
    }

    async probe() {
      if (!this.shouldTryDaemon()) return this.getStatus();
      try {
        await this.connect({ force: true });
        await this.ping();
      } catch (_) {}
      return this.getStatus();
    }

    async getCacheStats() {
      if (!this.isConnected()) return null;
      return new Promise((resolve, reject) => {
        const id = this._nextReqId++;
        const timeoutId = setTimeout(() => {
          this._pendingCacheOps.delete(id);
          reject(new Error("Daemon cache stats timed out"));
        }, PING_TIMEOUT_MS);
        this._pendingCacheOps.set(id, { resolve, reject, timeoutId });
        if (!this._send({ type: "cache_stats" })) {
          clearTimeout(timeoutId);
          this._pendingCacheOps.delete(id);
          reject(new Error("Daemon unavailable"));
        }
      });
    }
  }

  return {
    IchessDaemonClient,
    validateLoopbackDaemonUrl,
    normalizeDaemonConfig,
    DEFAULT_DAEMON_CONFIG,
  };
});
