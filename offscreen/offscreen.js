// ─── iChess Coach v4 – Persistent Offscreen Engine Hub ──────────────────────
// Hosts both Komodo (~16 MB) and Torch (~26 MB) Web Workers inside a single
// persistent MV3 offscreen document so WASM stays warm across tabs and reloads.
// Workers are strictly lazy-loaded on first real demand.

(() => {
  "use strict";

  if (globalThis.__ichessOffscreenInitialized) return;
  globalThis.__ichessOffscreenInitialized = true;

  const LOG_PREFIX = "[iChess Offscreen]";
  const PORT_NAME = "ichess-offscreen";
  const RECONNECT_BASE_MS = 150;
  const RECONNECT_MAX_MS = 3000;
  const ENGINE_READY_TIMEOUT_MS = 20000;
  const REQUEST_TIMEOUT_MS = 45000;

  // ─── Port management (auto-reconnect when MV3 service worker restarts) ───
  let bgPort = null;
  let reconnectTimer = null;
  let reconnectAttempts = 0;

  function postToBg(message) {
    if (!bgPort) return false;
    try {
      bgPort.postMessage(message);
      return true;
    } catch (err) {
      console.warn(LOG_PREFIX, "Port send failed:", err && err.message);
      handlePortDisconnect();
      return false;
    }
  }

  function scheduleReconnect() {
    if (reconnectTimer) return;
    const delay = Math.min(
      RECONNECT_MAX_MS,
      RECONNECT_BASE_MS * Math.pow(2, reconnectAttempts),
    );
    reconnectAttempts += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connectPort();
    }, delay);
  }

  function handlePortDisconnect() {
    if (bgPort) {
      try {
        bgPort.onMessage.removeListener(onBgMessage);
        bgPort.onDisconnect.removeListener(handlePortDisconnect);
      } catch (_) {}
      bgPort = null;
    }
    scheduleReconnect();
  }

  function connectPort() {
    if (bgPort) return bgPort;
    try {
      const port = chrome.runtime.connect({ name: PORT_NAME });
      bgPort = port;
      reconnectAttempts = 0;
      port.onMessage.addListener(onBgMessage);
      port.onDisconnect.addListener(handlePortDisconnect);
      postToBg({
        type: "OFFSCREEN_READY",
        status: getEngineStatus(),
      });
      return port;
    } catch (err) {
      console.warn(LOG_PREFIX, "Port connect failed:", err && err.message);
      scheduleReconnect();
      return null;
    }
  }

  // Wake/reconnect trigger from background.js if SW restarted.
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.target !== "offscreen") return;
    if (message.type === "OFFSCREEN_RECONNECT") {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      connectPort();
      sendResponse({ ok: true, status: getEngineStatus() });
      return true;
    }
    if (message.type === "OFFSCREEN_STATUS") {
      sendResponse({ ok: true, status: getEngineStatus() });
      return true;
    }
  });

  // ─── Shared coach asset cache (avoids re-fetching .json/.bzp across tabs) ──
  const coachAssetCache = new Map();

  function normalizeCoachAssetPath(assetPath) {
    if (!assetPath) return "";
    if (assetPath.startsWith("coach-assets/")) {
      return `scripts/${assetPath}`;
    }
    return assetPath;
  }

  async function fetchCoachAsset(assetPath) {
    const resolvedPath = normalizeCoachAssetPath(assetPath);
    if (!resolvedPath) return "";
    if (coachAssetCache.has(resolvedPath)) {
      return coachAssetCache.get(resolvedPath);
    }
    const promise = fetch(chrome.runtime.getURL(resolvedPath))
      .then((res) => {
        if (!res.ok) throw new Error(`Coach asset HTTP ${res.status}: ${resolvedPath}`);
        return res.text();
      })
      .catch((err) => {
        coachAssetCache.delete(resolvedPath);
        throw err;
      });
    coachAssetCache.set(resolvedPath, promise);
    return promise;
  }

  // ─── Komodo Manager (strictly lazy-loaded) ───────────────────────────────
  const komodoState = {
    worker: null,
    status: "idle", // "idle" | "loading" | "ready" | "error"
    readyPromise: null,
    lastConfigKey: "",
    currentConfig: {
      elo: 3500,
      depth: 10,
      multipv: 5,
      personality: "Default",
    },
    activeJob: null,
    pendingTimers: new Set(),
  };

  function resolveKomodoLines(infoLines, lastDepth, multipv, fen, side) {
    const results = [];
    const seenMoves = new Set();
    const sideToMove = (fen && fen.split(" ")[1]) || "w";

    for (const infoLine of infoLines) {
      if (!infoLine.includes(" pv ")) continue;
      if (lastDepth > 0 && !infoLine.includes(`depth ${lastDepth} `)) continue;

      const parts = infoLine.split(/\s+/);
      const mpvIndex = parts.indexOf("multipv");
      const mpv = mpvIndex !== -1 ? parseInt(parts[mpvIndex + 1], 10) : 1;
      if (!Number.isNaN(mpv) && mpv > multipv) continue;

      let evalScore = null;
      const scoreIndex = parts.indexOf("score");
      if (scoreIndex !== -1 && scoreIndex + 2 < parts.length) {
        const type = parts[scoreIndex + 1];
        let value = parseInt(parts[scoreIndex + 2], 10);
        if (!Number.isNaN(value)) {
          if (sideToMove === "b") value = -value;
          if (type === "cp") {
            const v = (value / 100).toFixed(2);
            evalScore = value >= 0 ? `+${v}` : `${v}`;
          } else if (type === "mate") {
            evalScore = `#${value}`;
          }
        }
      }

      const pvIndex = parts.indexOf("pv");
      if (pvIndex !== -1 && pvIndex + 1 < parts.length) {
        const move = parts[pvIndex + 1];
        if (move && move.length >= 4 && !seenMoves.has(move)) {
          seenMoves.add(move);
          results.push({
            from: move.slice(0, 2),
            to: move.slice(2, 4),
            promotion: move.length > 4 ? move.slice(4, 5) : undefined,
            eval: evalScore,
            fen,
            side,
          });
        }
      }
    }

    return results;
  }

  function clearKomodoJob(job, reason, payload) {
    if (!job || job.settled) return;
    job.settled = true;
    if (job.timeoutId) clearTimeout(job.timeoutId);
    if (komodoState.activeJob === job) {
      komodoState.activeJob = null;
    }
    if (reason === "resolve") {
      job.resolve(payload);
    } else {
      job.reject(payload);
    }
  }

  function handleKomodoWorkerMessage(event) {
    const line = event.data;
    if (typeof line !== "string") return;

    if (komodoState.status === "loading" && (line === "uciok" || line === "readyok")) {
      komodoState.status = "ready";
      if (komodoState._resolveReady) {
        const r = komodoState._resolveReady;
        komodoState._resolveReady = null;
        r();
      }
    }

    const job = komodoState.activeJob;
    if (!job || job.settled) return;

    if (line.startsWith("info ")) {
      job.infoLines.push(line);
      const parts = line.split(/\s+/);
      const depthIndex = parts.indexOf("depth");
      if (depthIndex !== -1 && depthIndex + 1 < parts.length) {
        const d = parseInt(parts[depthIndex + 1], 10);
        if (!Number.isNaN(d) && d >= job.lastDepth) {
          job.lastDepth = d;
        }
      }
      return;
    }

    if (line.startsWith("bestmove")) {
      const parts = line.trim().split(/\s+/);
      const bestMove = parts[1] || "";

      // Book/instant move when engine emits no search info lines.
      let results = resolveKomodoLines(
        job.infoLines,
        job.lastDepth,
        job.multipv,
        job.fen,
        job.side,
      );

      if (results.length === 0 && bestMove && bestMove !== "(none)" && bestMove.length >= 4) {
        results = [
          {
            from: bestMove.slice(0, 2),
            to: bestMove.slice(2, 4),
            promotion: bestMove.length > 4 ? bestMove.slice(4, 5) : undefined,
            eval: job.infoLines.length === 0 ? "book" : "0.00",
            fen: job.fen,
            side: job.side,
          },
        ];
      }

      clearKomodoJob(job, "resolve", results);
    }
  }

  function handleKomodoWorkerError(err) {
    const msg = (err && err.message) || "Komodo worker error";
    console.error(LOG_PREFIX, "Komodo error:", msg);
    komodoState.status = "error";
    if (komodoState._rejectReady) {
      const rej = komodoState._rejectReady;
      komodoState._rejectReady = null;
      rej(new Error(msg));
    }
    if (komodoState.activeJob) {
      clearKomodoJob(komodoState.activeJob, "reject", new Error(msg));
    }
    terminateKomodo();
  }

  function applyKomodoConfig(cfg) {
    if (!komodoState.worker || !cfg) return;
    const merged = {
      elo: cfg.elo ?? komodoState.currentConfig.elo,
      depth: cfg.depth ?? komodoState.currentConfig.depth,
      multipv: cfg.multipv ?? cfg.lines ?? komodoState.currentConfig.multipv,
      personality: cfg.personality ?? cfg.style ?? komodoState.currentConfig.personality,
    };
    const key = `${merged.elo}|${merged.multipv}|${merged.personality}`;
    komodoState.currentConfig = merged;
    if (key === komodoState.lastConfigKey) return;
    komodoState.lastConfigKey = key;

    komodoState.worker.postMessage(`setoption name Personality value ${merged.personality}`);
    komodoState.worker.postMessage("setoption name UCI LimitStrength value true");
    komodoState.worker.postMessage(`setoption name UCI Elo value ${merged.elo}`);
    komodoState.worker.postMessage(`setoption name MultiPV value ${merged.multipv}`);
  }

  function ensureKomodo(cfg) {
    if (komodoState.worker && komodoState.readyPromise) {
      if (cfg) applyKomodoConfig(cfg);
      return komodoState.readyPromise;
    }

    komodoState.status = "loading";
    komodoState.lastConfigKey = "";

    const workerUrl = chrome.runtime.getURL("engine/komodo.js");
    const worker = new Worker(workerUrl);
    komodoState.worker = worker;

    komodoState.readyPromise = new Promise((resolve, reject) => {
      let timer = setTimeout(() => {
        if (komodoState.status === "loading") {
          // Some WASM builds don't always emit uciok before accepting commands; proceed cautiously.
          komodoState.status = "ready";
          komodoState._resolveReady = null;
          komodoState._rejectReady = null;
          resolve();
        }
      }, ENGINE_READY_TIMEOUT_MS);
      komodoState.pendingTimers.add(timer);

      komodoState._resolveReady = () => {
        clearTimeout(timer);
        komodoState.pendingTimers.delete(timer);
        resolve();
      };
      komodoState._rejectReady = (err) => {
        clearTimeout(timer);
        komodoState.pendingTimers.delete(timer);
        reject(err);
      };

      worker.addEventListener("message", handleKomodoWorkerMessage);
      worker.addEventListener("error", handleKomodoWorkerError);
      worker.postMessage("uci");
      applyKomodoConfig(cfg || komodoState.currentConfig);
    });

    return komodoState.readyPromise;
  }

  function terminateKomodo() {
    for (const timer of komodoState.pendingTimers) {
      clearTimeout(timer);
    }
    komodoState.pendingTimers.clear();
    if (komodoState.activeJob) {
      clearKomodoJob(komodoState.activeJob, "reject", new Error("Komodo terminated"));
    }
    if (komodoState.worker) {
      try {
        komodoState.worker.terminate();
      } catch (_) {}
      komodoState.worker = null;
    }
    komodoState.readyPromise = null;
    komodoState.lastConfigKey = "";
    komodoState._resolveReady = null;
    komodoState._rejectReady = null;
    if (komodoState.status !== "error") {
      komodoState.status = "idle";
    }
  }

  async function runKomodoEval(payload) {
    const { fen, side = "white", config: cfg = {} } = payload || {};
    if (!fen || typeof fen !== "string") {
      throw new Error("Missing FEN for Komodo evaluation");
    }

    await ensureKomodo(cfg);
    if (!komodoState.worker) {
      throw new Error("Komodo worker unavailable");
    }

    applyKomodoConfig(cfg);
    const depth = Number(cfg.depth ?? komodoState.currentConfig.depth) || 10;
    const multipv = Number(cfg.multipv ?? cfg.lines ?? komodoState.currentConfig.multipv) || 5;

    // Cancel any previous active job cleanly before starting the new search.
    if (komodoState.activeJob) {
      try {
        komodoState.worker.postMessage("stop");
      } catch (_) {}
      clearKomodoJob(komodoState.activeJob, "resolve", { superseded: true, moves: [] });
    }

    return new Promise((resolve, reject) => {
      const job = {
        fen,
        side,
        depth,
        multipv,
        infoLines: [],
        lastDepth: 0,
        settled: false,
        resolve,
        reject,
        timeoutId: setTimeout(() => {
          clearKomodoJob(job, "reject", new Error("Komodo evaluation timed out"));
        }, REQUEST_TIMEOUT_MS),
      };
      komodoState.activeJob = job;

      try {
        komodoState.worker.postMessage(`position fen ${fen}`);
        komodoState.worker.postMessage(`go depth ${depth}`);
      } catch (err) {
        clearKomodoJob(job, "reject", err);
      }
    });
  }

  // ─── Torch Manager (strictly lazy-loaded) ────────────────────────────────
  const torchState = {
    worker: null,
    status: "idle", // "idle" | "loading" | "ready" | "error"
    readyPromise: null,
    loadedCoachKey: "",
    activeJob: null,
    pendingTimers: new Set(),
  };

  function clearTorchJob(job, reason, payload) {
    if (!job || job.settled) return;
    job.settled = true;
    if (job.timeoutId) clearTimeout(job.timeoutId);
    if (torchState.activeJob === job) {
      torchState.activeJob = null;
    }
    if (reason === "resolve") {
      job.resolve(payload);
    } else {
      job.reject(payload);
    }
  }

  function handleTorchWorkerMessage(event) {
    const raw = event.data;
    if (typeof raw !== "string") return;

    if (torchState.status === "loading" && (raw === "uciok" || raw === "readyok")) {
      torchState.status = "ready";
      if (torchState._resolveReady) {
        const r = torchState._resolveReady;
        torchState._resolveReady = null;
        r();
      }
      return;
    }

    const job = torchState.activeJob;
    if (!job || job.settled) return;

    if (raw.includes("ABORD") || raw.includes("ABORT")) {
      clearTorchJob(job, "reject", new Error("Torch engine aborted"));
      return;
    }

    let cleanRaw = raw;
    if (cleanRaw.startsWith("json ")) {
      cleanRaw = cleanRaw.slice(5).trim();
    } else if (!cleanRaw.startsWith("{")) {
      return;
    }

    try {
      const data = JSON.parse(cleanRaw);
      const last = data?.positions?.[data.positions.length - 1];
      if (!last) return;

      const whiteAccuracy = data?.CAPS?.white?.all;
      const blackAccuracy = data?.CAPS?.black?.all;
      const blackElo = data?.reportCard?.black?.effectiveElo;
      const whiteElo = data?.reportCard?.white?.effectiveElo;
      const talliesWhite = data?.tallies?.white || null;
      const talliesBlack = data?.tallies?.black || null;

      const classificationName = last.classificationName;
      const fen = last.fen;
      const audioUrlHash = last?.playedMove?.speech?.[0]?.audioUrlHash || null;
      const sentence = last?.playedMove?.speech?.[0]?.sentence?.[0] || "";
      const moveLan = last?.playedMove?.moveLan || "";
      const urlAudio = audioUrlHash && job.coachLink ? `${job.coachLink}${audioUrlHash}.mp3` : null;

      clearTorchJob(job, "resolve", {
        classificationName,
        fen,
        urlAudio,
        audioUrlHash,
        sentence,
        moveLan,
        whiteAccuracy,
        whiteElo,
        blackAccuracy,
        blackElo,
        talliesWhite,
        talliesBlack,
      });
    } catch (_) {
      // Ignore non-JSON or partial engine output lines.
    }
  }

  function handleTorchWorkerError(err) {
    const msg = (err && err.message) || "Torch worker error";
    console.error(LOG_PREFIX, "Torch error:", msg);
    torchState.status = "error";
    if (torchState._rejectReady) {
      const rej = torchState._rejectReady;
      torchState._rejectReady = null;
      rej(new Error(msg));
    }
    if (torchState.activeJob) {
      clearTorchJob(torchState.activeJob, "reject", new Error(msg));
    }
    terminateTorch();
  }

  function sendTorch(cmd) {
    if (torchState.worker && cmd) {
      torchState.worker.postMessage(cmd);
    }
  }

  function sendTorchBaseOptions(depth2 = 10) {
    sendTorch("setoption name UseDeclarativePositionCommand value true");
    sendTorch("setoption name BlackElo value 3200");
    sendTorch("setoption name WhiteElo value 3200");
    sendTorch("setoption name HandleContinuations value true");
    sendTorch(`setoption name HandleContinuationsDepth value ${depth2}`);
    sendTorch("setoption name UserColor value white");
    sendTorch("setoption name BotChatPrioritizePlayerMove value true");
    sendTorch("setoption name SerializeSpeechDetails value true");
    sendTorch("setoption name AllowBoardEventsWithoutSpeech value true");
    sendTorch("setoption name ServeCommandV2 value true");
    sendTorch("setoption name SpeechV3 value true");
    sendTorch("setoption name ClassificationV3 value true");
    sendTorch("setoption name UCI_Chess960 value false");
    sendTorch("setoption name UseRatingRanges value true");
  }

  async function ensureTorchCoach(coachMeta, depth2 = 10) {
    if (!coachMeta || !coachMeta.asset) {
      throw new Error("Missing coach metadata for Torch");
    }

    if (!torchState.worker || !torchState.readyPromise) {
      torchState.status = "loading";
      torchState.loadedCoachKey = "";

      const workerUrl = chrome.runtime.getURL("engine/torch.js");
      const worker = new Worker(workerUrl);
      torchState.worker = worker;

      torchState.readyPromise = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (torchState.status === "loading") {
            torchState.status = "ready";
            torchState._resolveReady = null;
            torchState._rejectReady = null;
            resolve();
          }
        }, ENGINE_READY_TIMEOUT_MS);
        torchState.pendingTimers.add(timer);

        torchState._resolveReady = () => {
          clearTimeout(timer);
          torchState.pendingTimers.delete(timer);
          resolve();
        };
        torchState._rejectReady = (err) => {
          clearTimeout(timer);
          torchState.pendingTimers.delete(timer);
          reject(err);
        };

        worker.addEventListener("message", handleTorchWorkerMessage);
        worker.addEventListener("error", handleTorchWorkerError);
        sendTorchBaseOptions(depth2);
        // Resolve after initial setup commands; Torch accepts options/assets immediately.
        // Still allow uciok/readyok to mark ready early.
        if (torchState.status === "loading") {
          torchState.status = "ready";
          if (torchState._resolveReady) {
            const r = torchState._resolveReady;
            torchState._resolveReady = null;
            r();
          }
        }
      });
    }

    await torchState.readyPromise;

    const coachKey = `${coachMeta.asset}|${coachMeta.prefix}|${coachMeta.lang}`;
    if (coachKey !== torchState.loadedCoachKey) {
      const assetText = await fetchCoachAsset(coachMeta.asset);
      sendTorch(`setoption name Language value ${coachMeta.lang}`);
      sendTorch(`${coachMeta.prefix} ${assetText}`);
      sendTorch(`setoption name Language value ${coachMeta.lang}`);
      torchState.loadedCoachKey = coachKey;
    }
  }

  function terminateTorch() {
    for (const timer of torchState.pendingTimers) {
      clearTimeout(timer);
    }
    torchState.pendingTimers.clear();
    if (torchState.activeJob) {
      clearTorchJob(torchState.activeJob, "reject", new Error("Torch terminated"));
    }
    if (torchState.worker) {
      try {
        torchState.worker.terminate();
      } catch (_) {}
      torchState.worker = null;
    }
    torchState.readyPromise = null;
    torchState.loadedCoachKey = "";
    torchState._resolveReady = null;
    torchState._rejectReady = null;
    if (torchState.status !== "error") {
      torchState.status = "idle";
    }
  }

  async function runTorchAnalyze(payload) {
    const {
      movesString,
      side = "white",
      whiteElo = 3200,
      blackElo = 3200,
      depth2 = 10,
      coachMeta,
    } = payload || {};

    if (!movesString || typeof movesString !== "string") {
      throw new Error("Missing movesString for Torch analysis");
    }

    await ensureTorchCoach(coachMeta, depth2);
    if (!torchState.worker) {
      throw new Error("Torch worker unavailable");
    }

    if (torchState.activeJob) {
      clearTorchJob(torchState.activeJob, "resolve", { superseded: true });
    }

    return new Promise((resolve, reject) => {
      const job = {
        coachLink: (coachMeta && coachMeta.link) || "",
        settled: false,
        resolve,
        reject,
        timeoutId: setTimeout(() => {
          clearTorchJob(job, "reject", new Error("Torch analysis timed out"));
        }, REQUEST_TIMEOUT_MS),
      };
      torchState.activeJob = job;

      try {
        sendTorch(`setoption name UserColor value ${side}`);
        sendTorch(`setoption name HandleContinuationsDepth value ${depth2}`);
        sendTorch(`setoption name BlackElo value ${blackElo || 3200}`);
        sendTorch(`setoption name WhiteElo value ${whiteElo || 3200}`);
        sendTorch(movesString);
        sendTorch("fetch analysis");
      } catch (err) {
        clearTorchJob(job, "reject", err);
      }
    });
  }

  // ─── Status & Router ─────────────────────────────────────────────────────
  function getEngineStatus() {
    return {
      komodo: komodoState.status,
      torch: torchState.status,
      komodoLoaded: Boolean(komodoState.worker),
      torchLoaded: Boolean(torchState.worker),
      loadedCoachKey: torchState.loadedCoachKey || null,
    };
  }

  function reply(clientId, reqId, ok, data, error) {
    postToBg({
      type: "ENGINE_RESPONSE",
      clientId,
      reqId,
      ok,
      data,
      error: error ? String(error.message || error) : undefined,
    });
  }

  async function onBgMessage(message) {
    if (!message || typeof message !== "object") return;
    const { type, clientId, reqId, payload } = message;

    if (type === "PING") {
      postToBg({ type: "PONG", status: getEngineStatus() });
      return;
    }

    if (type === "CLIENT_DISCONNECTED") {
      // Do not terminate shared warm WASM workers when a single tab closes.
      return;
    }

    if (type === "ENGINE_STATUS") {
      reply(clientId, reqId, true, getEngineStatus());
      return;
    }

    if (type === "KOMODO_INIT") {
      try {
        await ensureKomodo(payload && payload.config);
        reply(clientId, reqId, true, { status: komodoState.status });
      } catch (err) {
        reply(clientId, reqId, false, null, err);
      }
      return;
    }

    if (type === "KOMODO_CONFIG") {
      if (komodoState.worker) {
        applyKomodoConfig(payload && payload.config);
      }
      reply(clientId, reqId, true, {
        status: komodoState.status,
        applied: Boolean(komodoState.worker),
      });
      return;
    }

    if (type === "KOMODO_EVAL") {
      try {
        const result = await runKomodoEval(payload);
        if (result && result.superseded) {
          reply(clientId, reqId, true, { superseded: true, moves: [] });
        } else {
          reply(clientId, reqId, true, { moves: Array.isArray(result) ? result : [] });
        }
      } catch (err) {
        reply(clientId, reqId, false, null, err);
      }
      return;
    }

    if (type === "KOMODO_STOP") {
      if (komodoState.worker) {
        try {
          komodoState.worker.postMessage("stop");
        } catch (_) {}
      }
      if (komodoState.activeJob) {
        clearKomodoJob(komodoState.activeJob, "resolve", { superseded: true, moves: [] });
      }
      reply(clientId, reqId, true, { stopped: true });
      return;
    }

    if (type === "KOMODO_TERMINATE") {
      terminateKomodo();
      reply(clientId, reqId, true, { status: komodoState.status });
      return;
    }

    if (type === "TORCH_INIT") {
      try {
        await ensureTorchCoach(payload && payload.coachMeta, payload && payload.depth2);
        reply(clientId, reqId, true, { status: torchState.status });
      } catch (err) {
        reply(clientId, reqId, false, null, err);
      }
      return;
    }

    if (type === "TORCH_ANALYZE") {
      try {
        const result = await runTorchAnalyze(payload);
        reply(clientId, reqId, true, result);
      } catch (err) {
        reply(clientId, reqId, false, null, err);
      }
      return;
    }

    if (type === "TORCH_TERMINATE") {
      terminateTorch();
      reply(clientId, reqId, true, { status: torchState.status });
      return;
    }
  }

  // Establish initial port connection without spawning either WASM engine.
  connectPort();
})();
