// ─── iChess Coach v4 – Engine Hub Client & UI Delegation ────────────────────
// Loaded after core.js and ui-shell.js.
// Provides: toggleCoachMenu, IchessEngineHub, engine, coach, keyMove,
//   createSimpleAccuracyDisplay, CoachEngine, onCoachChanged, syncCoachInstance

function toggleCoachMenu() {
  if (typeof IchessUI === "undefined") return;
  IchessUI.toggleCoachMenu({
    config,
    saveConfig(nextCfg) {
      chrome.storage.local.set({ chessConfig: nextCfg });
    },
    getAssetUrl(path) {
      return chrome.runtime.getURL(path);
    },
    onToggleEvalBar(enabled) {
      if (!enabled) {
        const el = document.querySelector("#customEval");
        if (el) el.remove();
      } else if (typeof window.__ichessEnsureEvalBar === "function") {
        window.__ichessEnsureEvalBar();
      }
    },
    onOpenPgn() {
      chrome.runtime.sendMessage({ type: "OPEN_PGN_ANALYSIS" }, () => {
        void chrome.runtime.lastError;
      });
    },
    getDaemonStatus() {
      return IchessEngineHub.getDaemonStatus();
    },
    probeDaemon() {
      return IchessEngineHub.probeDaemon();
    },
    onDaemonConfigChange(partial) {
      return IchessEngineHub.updateDaemonConfig(partial);
    },
    onDaemonStatus(fn) {
      return IchessEngineHub.onDaemonStatus(fn);
    },
    onReset() {
      config.coach = 999;
      config.depth2 = 10;
      config.moveClassification = false;
      config.speach = false;
      config.showSubtitles = false;
      config.showAccWidget = true;
      config.showEval = false;
      config.engineBackend = "auto";
      config.daemonUrl = "ws://127.0.0.1:27182";
      config.daemonThreads = 0;
      config.daemonHashMb = 256;
      IchessEngineHub.updateDaemonConfig({
        engineBackend: config.engineBackend,
        daemonUrl: config.daemonUrl,
        daemonThreads: config.daemonThreads,
        daemonHashMb: config.daemonHashMb,
      });
      chrome.storage.local.set({ chessConfig: config });
    },
  });
}

// ─── Offscreen Engine Hub Port Client (auto-reconnecting + cancellation) ────
const IchessEngineHub = (() => {
  const PORT_NAME = "ichess-client";
  const RECONNECT_BASE_MS = 150;
  const RECONNECT_MAX_MS = 3000;
  const REQUEST_TIMEOUT_MS = 50000;

  let port = null;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let nextReqId = 1;
  let komodoReqSeq = 0;
  let torchReqSeq = 0;
  let contextInvalidated = false;
  const pending = new Map(); // reqId -> { resolve, reject, timeoutId, type }
  const reconnectListeners = new Set();
  const daemonStatusListeners = new Set();
  let lastDaemonSnapshot = null;

  function isContextValid() {
    if (contextInvalidated) return false;
    try {
      return Boolean(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id);
    } catch (_) {
      contextInvalidated = true;
      return false;
    }
  }

  function rejectAllPending(reason) {
    for (const [reqId, entry] of pending.entries()) {
      clearTimeout(entry.timeoutId);
      pending.delete(reqId);
      entry.reject(new Error(reason));
    }
  }

  function notifyDaemonStatus(snap) {
    lastDaemonSnapshot = snap;
    for (const fn of daemonStatusListeners) {
      try {
        fn(snap);
      } catch (_) {}
    }
  }

  function onPortMessage(message) {
    if (!message || typeof message !== "object") return;
    if (message.type === "PORT_READY" || message.type === "PONG") return;

    if (message.type === "DAEMON_STATUS_PUSH") {
      notifyDaemonStatus(message);
      return;
    }

    if (message.type === "ENGINE_RESPONSE" && message.reqId !== undefined) {
      const entry = pending.get(message.reqId);
      if (!entry) return;
      clearTimeout(entry.timeoutId);
      pending.delete(message.reqId);
      if (message.ok) {
        entry.resolve(message.data);
      } else {
        entry.reject(new Error(message.error || "Engine hub request failed"));
      }
    }
  }

  function scheduleReconnect() {
    if (reconnectTimer || !isContextValid()) return;
    const delay = Math.min(
      RECONNECT_MAX_MS,
      RECONNECT_BASE_MS * Math.pow(2, reconnectAttempts),
    );
    reconnectAttempts += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      ensurePort(true);
    }, delay);
  }

  function onPortDisconnect() {
    const lastErr =
      typeof chrome !== "undefined" && chrome.runtime
        ? chrome.runtime.lastError
        : null;
    if (lastErr && String(lastErr.message).includes("Extension context invalidated")) {
      contextInvalidated = true;
    }
    if (port) {
      try {
        port.onMessage.removeListener(onPortMessage);
        port.onDisconnect.removeListener(onPortDisconnect);
      } catch (_) {}
      port = null;
    }
    rejectAllPending("Engine hub disconnected");
    scheduleReconnect();
  }

  function ensurePort(isReconnect = false) {
    if (port) return port;
    if (!isContextValid()) return null;
    try {
      const nextPort = chrome.runtime.connect({ name: PORT_NAME });
      port = nextPort;
      reconnectAttempts = 0;
      nextPort.onMessage.addListener(onPortMessage);
      nextPort.onDisconnect.addListener(onPortDisconnect);
      if (isReconnect) {
        for (const fn of reconnectListeners) {
          try {
            fn();
          } catch (_) {}
        }
      }
      return nextPort;
    } catch (err) {
      if (err && String(err.message).includes("Extension context invalidated")) {
        contextInvalidated = true;
        return null;
      }
      scheduleReconnect();
      return null;
    }
  }

  function send(type, payload = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      if (!isContextValid()) {
        reject(new Error("Extension context invalidated"));
        return;
      }
      const activePort = ensurePort(false);
      if (!activePort) {
        reject(new Error("Engine hub port unavailable"));
        return;
      }
      const reqId = nextReqId++;
      const timeoutId = setTimeout(() => {
        if (!pending.has(reqId)) return;
        pending.delete(reqId);
        reject(new Error(`Engine hub request timed out (${type})`));
      }, timeoutMs);
      pending.set(reqId, { resolve, reject, timeoutId, type });
      try {
        activePort.postMessage({ type, reqId, payload });
      } catch (err) {
        clearTimeout(timeoutId);
        pending.delete(reqId);
        onPortDisconnect();
        reject(err);
      }
    });
  }

  function nextKomodoRequestId() {
    komodoReqSeq += 1;
    return komodoReqSeq;
  }

  function getLatestKomodoRequestId() {
    return komodoReqSeq;
  }

  function nextTorchRequestId() {
    torchReqSeq += 1;
    return torchReqSeq;
  }

  function getLatestTorchRequestId() {
    return torchReqSeq;
  }

  function cancel(target = "all") {
    if (target === "komodo" || target === "all") komodoReqSeq += 1;
    if (target === "torch" || target === "all") torchReqSeq += 1;
    return send("CANCEL_REQUEST", { engine: target }, 4000).catch(() => ({ cancelled: false }));
  }

  function playAudio(url) {
    if (!url) return Promise.resolve({ played: false });
    return send("PLAY_AUDIO", { url }, 15000).catch(() => ({ played: false }));
  }

  function prefetchAudio(url) {
    if (!url) return Promise.resolve({ cached: false });
    return send("PREFETCH_AUDIO", { url }, 12000).catch(() => ({ cached: false }));
  }

  function stopAudio() {
    return send("STOP_AUDIO", {}, 4000).catch(() => ({ stopped: false }));
  }

  function getCacheStats() {
    return send("CACHE_STATS", {}, 4000).catch(() => null);
  }

  function onReconnect(fn) {
    if (typeof fn === "function") reconnectListeners.add(fn);
    return () => reconnectListeners.delete(fn);
  }

  function getStatus() {
    return send("ENGINE_STATUS", {}, 5000);
  }

  function getDaemonStatus() {
    return send("DAEMON_STATUS", {}, 4000)
      .then((res) => {
        if (res) notifyDaemonStatus(res);
        return res;
      })
      .catch(() => lastDaemonSnapshot);
  }

  function probeDaemon() {
    return send("DAEMON_PROBE", {}, 6000)
      .then((res) => {
        if (res) notifyDaemonStatus(res);
        return res;
      })
      .catch(() => lastDaemonSnapshot);
  }

  function updateDaemonConfig(cfg = {}) {
    return send("DAEMON_CONFIG", cfg, 4000)
      .then((res) => {
        if (res) notifyDaemonStatus(res);
        return res;
      })
      .catch(() => null);
  }

  function onDaemonStatus(fn) {
    if (typeof fn === "function") daemonStatusListeners.add(fn);
    return () => daemonStatusListeners.delete(fn);
  }

  if (isContextValid()) {
    ensurePort(false);
  }

  return {
    send,
    onReconnect,
    getStatus,
    getDaemonStatus,
    probeDaemon,
    updateDaemonConfig,
    onDaemonStatus,
    isContextValid,
    nextKomodoRequestId,
    getLatestKomodoRequestId,
    nextTorchRequestId,
    getLatestTorchRequestId,
    cancel,
    playAudio,
    prefetchAudio,
    stopAudio,
    getCacheStats,
  };
})();

class komodo {
  constructor({
    elo = config.elo,
    depth = config.depth,
    multipv = config.lines,
    threads = 2,
    hash = 128,
    personality = config.style,
  }) {
    this.elo = elo;
    this.depth = depth;
    this.multipv = multipv;
    this.threads = threads;
    this.hash = hash;
    this.personality = personality;
    this.activated = false;
    this.ready = Promise.resolve();
    IchessEngineHub.onReconnect(() => {
      if (this.activated) {
        IchessEngineHub.send("KOMODO_CONFIG", {
          config: this.getConfigPayload(),
        }).catch(() => {});
      }
    });
  }

  getConfigPayload() {
    return {
      elo: this.elo,
      depth: this.depth,
      multipv: this.multipv,
      personality: this.personality,
    };
  }

  async init() {
    this.activated = true;
    this.ready = IchessEngineHub.send("KOMODO_INIT", {
      config: this.getConfigPayload(),
    });
    return this.ready;
  }

  stop() {
    if (!this.activated) return Promise.resolve({ stopped: false });
    return IchessEngineHub.cancel("komodo");
  }

  hardStop() {
    this.activated = false;
    return IchessEngineHub.cancel("komodo");
  }

  quit() {
    this.activated = false;
    return IchessEngineHub.send("KOMODO_TERMINATE", {}, 5000).catch(() => null);
  }

  async restartWorker() {
    await this.quit();
    return this.init();
  }

  setOptions() {
    if (!this.activated) return;
    IchessEngineHub.send("KOMODO_CONFIG", {
      config: this.getConfigPayload(),
    }).catch(() => {});
  }

  updateConfig(lines, depth, style, elo) {
    this.depth = depth;
    this.elo = elo;
    this.personality = style;
    this.multipv = lines;
    // Strict lazy-load: never boot Komodo WASM just because a setting changed.
    if (this.activated) {
      this.setOptions();
    }
  }

  async getMovesByFen(fen, side) {
    this.activated = true;
    const requestId = IchessEngineHub.nextKomodoRequestId();
    try {
      const response = await IchessEngineHub.send("KOMODO_EVAL", {
        fen,
        side,
        requestId,
        config: {
          elo: config.elo ?? this.elo,
          depth: this.depth,
          multipv: this.multipv,
          personality: this.personality,
        },
      });
      if (requestId !== IchessEngineHub.getLatestKomodoRequestId()) {
        return [];
      }
      if (debugEngine) {
        console.log("[iChess Komodo]", response);
      }
      if (!response || response.superseded || response.cancelled) return [];
      return Array.isArray(response.moves) ? response.moves : [];
    } catch (err) {
      if (debugEngine) {
        console.warn("[iChess Komodo] eval error:", err && err.message);
      }
      return [];
    }
  }
}

// Lazily constructed Komodo client backed by the persistent offscreen hub.
const engine = new Proxy(
  {},
  {
    get(target, prop) {
      if (prop === "updateConfig" && !target._instance) {
        return () => {};
      }
      if (!target._instance) {
        target._instance = new komodo({
          elo: config.elo,
          depth: config.depth,
          multipv: config.lines,
          threads: 2,
          hash: 128,
          personality: config.style,
        });
      }
      const value = target._instance[prop];
      return typeof value === "function" ? value.bind(target._instance) : value;
    },
  },
);

// ─── Key Move & Clamped Accuracy Widget ────────────────────────────────────
let keyMove = [];

function createSimpleAccuracyDisplay(
  initialWhiteAcc = 0,
  initialWhiteElo = 0,
  initialBlackAcc = 0,
  initialBlackElo = 0,
  side = "white",
  _statW = null,
  _statB = null,
  displayMode = 2,
) {
  if (typeof IchessUI !== "undefined") {
    return IchessUI.createAccuracyWidget({
      initialWhiteAcc,
      initialWhiteElo,
      initialBlackAcc,
      initialBlackElo,
      side,
      displayMode,
      storage:
        typeof chrome !== "undefined" && chrome.storage && chrome.storage.local
          ? chrome.storage.local
          : null,
    });
  }
  return { update() {}, destroy() {} };
}

// ─── Coach Engine (lazy offscreen hub client) ──────────────────────────────
function isCustomCoachActive(coachId) {
  return Boolean(
    typeof IchessCustomCoach !== "undefined" &&
      IchessCustomCoach.isCustomCoachId(coachId),
  );
}

function isAnyCoachActive(coachId) {
  return Boolean(
    isCustomCoachActive(coachId) ||
      (typeof coachId === "number" && coachId < 988),
  );
}

function resolveCoachEntry(coachId) {
  if (typeof coachId === "number" && coachId < 988 && coachs[coachId]) {
    return coachs[coachId];
  }
  if ((isCustomCoachActive(coachId) || config.moveClassification) && coachs[0]) {
    return coachs[0];
  }
  return null;
}

class CoachEngine {
  constructor() {
    this.activated = false;
    this.ready = Promise.resolve();
  }

  async init() {
    const entry = resolveCoachEntry(config.coach);
    if (!entry) return;
    this.activated = true;
    this.ready = IchessEngineHub.send("TORCH_INIT", {
      coachMeta: {
        lang: entry.lang,
        link: entry.link,
        prefix: entry.prefix,
        asset: entry.asset,
      },
      depth2: config.depth2,
    });
    return this.ready;
  }

  hardStop() {
    this.activated = false;
    IchessEngineHub.cancel("torch");
  }

  async restartWorker() {
    this.activated = false;
    await IchessEngineHub.send("TORCH_TERMINATE", {}, 5000).catch(() => null);
    return this.init();
  }

  send() {
    // Legacy no-op: commands are routed through the offscreen hub.
  }

  async setup() {
    return this.init();
  }

  async getChat(
    movesString,
    side = "white",
    whiteElo = 3200,
    blackElo = 3200,
  ) {
    const entry = resolveCoachEntry(config.coach);
    if (!entry || !movesString) return null;

    this.activated = true;
    const requestId = IchessEngineHub.nextTorchRequestId();
    try {
      const result = await IchessEngineHub.send("TORCH_ANALYZE", {
        movesString,
        side,
        whiteElo: whiteElo || 3200,
        blackElo: blackElo || 3200,
        depth2: config.depth2,
        requestId,
        coachMeta: {
          lang: entry.lang,
          link: entry.link,
          prefix: entry.prefix,
          asset: entry.asset,
        },
      });
      if (requestId !== IchessEngineHub.getLatestTorchRequestId()) {
        return null;
      }
      if (!result || result.superseded || result.cancelled) return null;
      if (result.talliesWhite) stat_0_white = result.talliesWhite;
      if (result.talliesBlack) stat_0_black = result.talliesBlack;
      return {
        classificationName: result.classificationName,
        fen: result.fen,
        urlAudio: result.urlAudio || null,
        sentence: result.sentence || "",
        moveLan: result.moveLan || "",
        whiteAccuracy: result.whiteAccuracy,
        whiteElo: result.whiteElo,
        blackAccuracy: result.blackAccuracy,
        blackElo: result.blackElo,
        cacheHit: Boolean(result.cacheHit),
      };
    } catch (err) {
      if (debugEngine) {
        console.warn("[iChess Torch] analyze error:", err && err.message);
      }
      return null;
    }
  }
}

// ─── Coach Initialization (strictly lazy; torch.wasm loads on demand) ──────
let coach = null;

function syncCoachInstance() {
  const needed =
    isAnyCoachActive(config.coach) ||
    Boolean(config.moveClassification);
  if (needed && !coach) {
    coach = new CoachEngine();
  } else if (!needed && coach) {
    coach.hardStop();
    coach = null;
  }
  if (isCustomCoachActive(config.coach)) {
    IchessCustomCoach.preloadCoach(config.coach);
  }
}

function onCoachChanged(newCoach) {
  if (typeof IchessCustomCoach !== "undefined") {
    IchessCustomCoach.stopAudio();
  }
  if (typeof IchessUI !== "undefined" && typeof IchessUI.hideCoachBubble === "function") {
    IchessUI.hideCoachBubble();
  }
  config.coach = newCoach;
  syncCoachInstance();
}
