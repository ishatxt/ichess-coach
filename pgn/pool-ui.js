// ─── iChess Coach v4 – PGN Parallel Analysis Pool Bar ──────────────────────
// Non-intrusive collapsible bar overlaid neatly at the bottom-right of
// pgn/index.html so users can run multi-worker PGN analysis with LRU caching,
// book/forced skipping, live ETA progress, and instant cancellation.

(() => {
  "use strict";

  if (window.__ichessPoolUiMounted) return;
  window.__ichessPoolUiMounted = true;

  function formatEta(ms) {
    if (!ms || ms <= 0) return "—";
    const sec = Math.ceil(ms / 1000);
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${String(s).padStart(2, "0")}s`;
  }

  function parsePgnToPositions(pgnText) {
    if (!pgnText || typeof pgnText !== "string") return [];
    const trimmed = pgnText.trim();
    if (!trimmed) return [];

    // Support direct FEN lines as a quick batch input too.
    if (typeof Chess === "function") {
      const chess = new Chess();
      const loaded = chess.load_pgn(trimmed, { sloppy: true });
      if (loaded) {
        const moves = chess.history({ verbose: true });
        const replay = new Chess();
        const positions = [];
        for (let i = 0; i < moves.length; i += 1) {
          const fenBefore = replay.fen();
          const legalMoves = replay.moves({ verbose: true });
          const move = moves[i];
          positions.push({
            ply: i,
            san: move.san,
            fen: fenBefore,
            legalMoveCount: legalMoves.length,
            forcedMove:
              legalMoves.length === 1
                ? legalMoves[0].from + legalMoves[0].to + (legalMoves[0].promotion || "")
                : null,
          });
          replay.move(move);
        }
        positions.push({
          ply: moves.length,
          san: null,
          fen: replay.fen(),
          legalMoveCount: replay.moves().length,
          forcedMove: null,
        });
        return positions;
      }
    }

    // Fallback: treat newline-separated FENs.
    return trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.split(/\s+/).length >= 4 && line.includes("/"))
      .map((fen, idx) => ({ ply: idx, fen, legalMoveCount: 0 }));
  }

  function injectStyles() {
    if (document.getElementById("ichess-pool-styles")) return;
    const style = document.createElement("style");
    style.id = "ichess-pool-styles";
    style.textContent = `
      #ichess-pool-dock {
        position: fixed;
        right: 16px;
        bottom: 16px;
        z-index: 99990;
        font-family: "DM Sans", -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
        color: var(--text-main, #f3f4f6);
      }
      #ichess-pool-fab {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 9px 14px;
        border-radius: 999px;
        border: 1px solid var(--border-strong, rgba(255,255,255,0.16));
        background: var(--bg-panel, #14161a);
        color: var(--text-main, #f3f4f6);
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
        transition: transform 0.16s ease, border-color 0.16s ease, background 0.16s ease;
      }
      #ichess-pool-fab[hidden] {
        display: none;
      }
      #ichess-pool-fab:hover {
        border-color: var(--accent, #c9a25e);
        transform: translateY(-1px);
      }
      #ichess-pool-fab .ic-pool-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--accent, #c9a25e);
      }
      #ichess-pool-panel {
        width: min(360px, calc(100vw - 32px));
        border-radius: 14px;
        border: 1px solid var(--border-strong, rgba(255,255,255,0.14));
        background: var(--bg-panel, #14161a);
        box-shadow: 0 20px 52px rgba(0, 0, 0, 0.48);
        overflow: hidden;
      }
      #ichess-pool-panel[hidden] { display: none; }
      .ic-pool-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 14px;
        border-bottom: 1px solid var(--border-row, rgba(255,255,255,0.08));
      }
      .ic-pool-title {
        font-size: 13px;
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .ic-pool-badge {
        font-family: "Space Mono", ui-monospace, monospace;
        font-size: 10.5px;
        font-weight: 600;
        padding: 2px 7px;
        border-radius: 6px;
        background: rgba(201, 162, 94, 0.14);
        border: 1px solid rgba(201, 162, 94, 0.36);
        color: var(--accent, #c9a25e);
      }
      .ic-pool-body {
        padding: 12px 14px 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .ic-pool-textarea {
        width: 100%;
        min-height: 78px;
        resize: vertical;
        padding: 9px 10px;
        border-radius: 8px;
        border: 1px solid var(--border-row, rgba(255,255,255,0.1));
        background: var(--bg-input, #0f1115);
        color: var(--text-main, #f3f4f6);
        font-family: "Space Mono", ui-monospace, monospace;
        font-size: 11px;
        line-height: 1.45;
        outline: none;
      }
      .ic-pool-textarea:focus {
        border-color: var(--accent, #c9a25e);
      }
      .ic-pool-controls {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
        color: var(--text-label, #a1a8b5);
      }
      .ic-pool-controls select {
        padding: 5px 8px;
        border-radius: 7px;
        border: 1px solid var(--border-row, rgba(255,255,255,0.12));
        background: var(--bg-input, #0f1115);
        color: var(--text-main, #f3f4f6);
        font-size: 12px;
      }
      .ic-pool-actions {
        display: flex;
        gap: 8px;
      }
      .ic-pool-btn {
        flex: 1;
        padding: 8px 12px;
        border-radius: 8px;
        border: 1px solid var(--border-strong, rgba(255,255,255,0.14));
        background: var(--bg-row, #1b1e24);
        color: var(--text-main, #f3f4f6);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.14s ease, border-color 0.14s ease;
      }
      .ic-pool-btn:hover:not(:disabled) {
        border-color: var(--accent, #c9a25e);
      }
      .ic-pool-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .ic-pool-btn.primary {
        background: var(--accent, #c9a25e);
        border-color: var(--accent, #c9a25e);
        color: #14161a;
      }
      .ic-pool-btn.danger {
        color: #e06c6c;
        border-color: rgba(208, 88, 88, 0.35);
      }
      .ic-pool-progress-track {
        width: 100%;
        height: 6px;
        border-radius: 999px;
        background: var(--bg-input, #0f1115);
        overflow: hidden;
        border: 1px solid var(--border-row, rgba(255,255,255,0.06));
      }
      .ic-pool-progress-fill {
        height: 100%;
        width: 0%;
        background: var(--accent, #c9a25e);
        transition: width 0.2s ease;
      }
      .ic-pool-status {
        font-family: "Space Mono", ui-monospace, monospace;
        font-size: 11px;
        color: var(--text-label, #a1a8b5);
        line-height: 1.45;
      }
      .ic-pool-note {
        font-size: 11px;
        color: var(--text-dim, #7c8494);
        line-height: 1.4;
      }
      .ic-pool-close {
        width: 26px;
        height: 26px;
        border-radius: 7px;
        border: 1px solid var(--border-row, rgba(255,255,255,0.1));
        background: transparent;
        color: var(--text-label, #a1a8b5);
        cursor: pointer;
        font-size: 15px;
        line-height: 1;
      }
      .ic-pool-close:hover {
        color: var(--text-main, #f3f4f6);
      }
    `;
    document.head.appendChild(style);
  }

  function mountPoolUi() {
    if (!document.body || document.getElementById("ichess-pool-dock")) return;
    injectStyles();

    const poolSize =
      typeof window.computeRecommendedPoolSize === "function"
        ? window.computeRecommendedPoolSize()
        : 2;
    const sharedCache =
      typeof window.IchessLRUCache === "function"
        ? new window.IchessLRUCache(2000)
        : null;

    let pool = null;
    let activeMode = "idle"; // "idle" | "daemon" | "wasm"
    const daemonClient =
      typeof window.IchessDaemonClient === "function"
        ? new window.IchessDaemonClient({
            config: window.DEFAULT_DAEMON_CONFIG || {
              engineBackend: "auto",
              daemonUrl: "ws://127.0.0.1:27182",
              daemonThreads: 0,
              daemonHashMb: 256,
            },
            autoReconnect: false,
            connectTimeoutMs: 700,
          })
        : null;

    if (
      daemonClient &&
      typeof chrome !== "undefined" &&
      chrome.storage &&
      chrome.storage.local
    ) {
      try {
        chrome.storage.local.get(["chessConfig"], (res) => {
          const cfg = res && res.chessConfig;
          if (cfg) {
            daemonClient.updateConfig({
              engineBackend: cfg.engineBackend,
              daemonUrl: cfg.daemonUrl,
              daemonThreads: cfg.daemonThreads,
              daemonHashMb: cfg.daemonHashMb,
            });
          }
        });
      } catch (_) {}
    }

    const dock = document.createElement("div");
    dock.id = "ichess-pool-dock";

    const fab = document.createElement("button");
    fab.id = "ichess-pool-fab";
    fab.type = "button";
    fab.innerHTML = `<span class="ic-pool-dot"></span><span>Parallel Pool</span>`;

    const panel = document.createElement("div");
    panel.id = "ichess-pool-panel";
    panel.hidden = true;

    const head = document.createElement("div");
    head.className = "ic-pool-head";
    const title = document.createElement("div");
    title.className = "ic-pool-title";
    title.textContent = "Parallel Analysis";
    const workerBadge = document.createElement("span");
    workerBadge.className = "ic-pool-badge";
    workerBadge.textContent = "Engine: WASM Pool";
    title.appendChild(workerBadge);
    const closeBtn = document.createElement("button");
    closeBtn.className = "ic-pool-close";
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Collapse parallel analysis panel");
    closeBtn.textContent = "\u00d7";
    head.appendChild(title);
    head.appendChild(closeBtn);

    const body = document.createElement("div");
    body.className = "ic-pool-body";

    const textarea = document.createElement("textarea");
    textarea.className = "ic-pool-textarea";
    textarea.placeholder = "Paste PGN moves or newline-separated FENs...";

    const controls = document.createElement("div");
    controls.className = "ic-pool-controls";
    const depthLbl = document.createElement("label");
    depthLbl.textContent = "Search depth";
    const depthSel = document.createElement("select");
    [8, 10, 12, 14].forEach((d) => {
      const opt = document.createElement("option");
      opt.value = String(d);
      opt.textContent = `Depth ${d}`;
      if (d === 10) opt.selected = true;
      depthSel.appendChild(opt);
    });
    controls.appendChild(depthLbl);
    controls.appendChild(depthSel);

    const progressTrack = document.createElement("div");
    progressTrack.className = "ic-pool-progress-track";
    const progressFill = document.createElement("div");
    progressFill.className = "ic-pool-progress-fill";
    progressTrack.appendChild(progressFill);

    const status = document.createElement("div");
    status.className = "ic-pool-status";
    status.textContent = "Ready · LRU cache warm (2,000 max entries)";

    const actions = document.createElement("div");
    actions.className = "ic-pool-actions";
    const runBtn = document.createElement("button");
    runBtn.type = "button";
    runBtn.className = "ic-pool-btn primary";
    runBtn.textContent = "Analyze PGN";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "ic-pool-btn danger";
    cancelBtn.textContent = "Cancel Analysis";
    cancelBtn.disabled = true;
    actions.appendChild(runBtn);
    actions.appendChild(cancelBtn);

    const note = document.createElement("div");
    note.className = "ic-pool-note";
    note.textContent = "Skips known opening book & forced single-move plies automatically.";

    const broRow = document.createElement("div");
    broRow.className = "ic-pool-controls";
    const broLbl = document.createElement("label");
    broLbl.style.display = "inline-flex";
    broLbl.style.alignItems = "center";
    broLbl.style.gap = "6px";
    broLbl.style.cursor = "pointer";
    const broCb = document.createElement("input");
    broCb.type = "checkbox";
    broCb.checked = true;
    const broSpan = document.createElement("span");
    broSpan.textContent = "Bro Coach voice + bubble";
    broLbl.appendChild(broCb);
    broLbl.appendChild(broSpan);

    const broBtn = document.createElement("button");
    broBtn.type = "button";
    broBtn.className = "ic-pool-btn";
    broBtn.style.flex = "0 0 auto";
    broBtn.style.padding = "5px 10px";
    broBtn.textContent = "Bro React";
    broBtn.onclick = () => {
      if (
        typeof window.IchessCustomCoach === "undefined" ||
        typeof window.IchessMoveDetector === "undefined"
      ) {
        status.textContent = "Custom coach module unavailable.";
        return;
      }
      const pgnText = textarea.value.trim();
      const hasPositions = parsePgnToPositions(pgnText);
      const broCfg = {
        coach: "custom:bro",
        speach: broCb.checked,
        showSubtitles: true,
        menuTheme: document.documentElement.classList.contains("dark") ||
          localStorage.getItem("chessh_dark_mode") !== "0"
          ? "dark"
          : "light",
      };
      if (hasPositions.length >= 2 && typeof Chess === "function") {
        const chess = new Chess();
        if (chess.load_pgn(pgnText, { sloppy: true })) {
          const hist = chess.history({ verbose: true });
          const replay = new Chess();
          let lastInteresting = null;
          for (let i = 0; i < hist.length; i += 1) {
            const fenBefore = replay.fen();
            const mv = hist[i];
            replay.move(mv);
            const fenAfter = replay.fen();
            const tags = window.IchessMoveDetector.detectTags({
              fenBefore,
              fenAfter,
              moveObj: mv,
              playerColor: mv.color,
              moveNumber: Math.floor(i / 2) + 1,
            });
            if (tags.some((t) => t !== "book" && t !== "good")) {
              lastInteresting = { fenBefore, fenAfter, moveObj: mv, playerColor: mv.color, moveNumber: Math.floor(i / 2) + 1, force: true };
            }
          }
          if (lastInteresting) {
            window.IchessCustomCoach.handleMove(lastInteresting, broCfg);
            status.textContent = `Bro reacted to ${lastInteresting.moveObj.san}`;
            return;
          }
        }
      }
      window.IchessCustomCoach.triggerEvent("custom:bro", "game_start", broCfg);
      status.textContent = "Bro hype check triggered";
    };
    broRow.appendChild(broLbl);
    broRow.appendChild(broBtn);

    body.appendChild(textarea);
    body.appendChild(controls);
    body.appendChild(progressTrack);
    body.appendChild(status);
    body.appendChild(actions);
    body.appendChild(broRow);
    body.appendChild(note);

    panel.appendChild(head);
    panel.appendChild(body);
    dock.appendChild(fab);
    dock.appendChild(panel);
    document.body.appendChild(dock);

    fab.onclick = () => {
      panel.hidden = false;
      fab.hidden = true;
    };
    closeBtn.onclick = () => {
      panel.hidden = true;
      fab.hidden = false;
    };

    cancelBtn.onclick = () => {
      if (activeMode === "daemon" && daemonClient) {
        daemonClient.cancelBatch();
      } else if (pool) {
        pool.cancel();
      }
      cancelBtn.disabled = true;
      runBtn.disabled = false;
      activeMode = "idle";
      status.textContent = "Analysis cancelled";
    };

    async function checkEngineBinary() {
      try {
        const res = await fetch("./engine/torch.wasm", { method: "HEAD" });
        return res.ok;
      } catch (_) {
        return false;
      }
    }

    runBtn.onclick = async () => {
      const positions = parsePgnToPositions(textarea.value);
      if (positions.length === 0) {
        status.textContent = "Paste a valid PGN or FEN list first.";
        return;
      }

      const depth = Number(depthSel.value) || 10;
      runBtn.disabled = true;
      cancelBtn.disabled = false;
      progressFill.style.width = "0%";

      // Prefer optional native Rust daemon batch analysis if running.
      if (daemonClient && daemonClient.shouldTryDaemon()) {
        try {
          status.textContent = `Checking native daemon for ${positions.length} plies...`;
          activeMode = "daemon";
          const outcome = await daemonClient.batchAnalyze(positions, {
            depth,
            skipBook: true,
            onProgress(p) {
              progressFill.style.width = `${p.percent}%`;
              const extras = [];
              if (p.cacheHits > 0) extras.push(`${p.cacheHits} cached`);
              if (p.skipped > 0) extras.push(`${p.skipped} skipped`);
              const etaPart = p.completed < p.total ? ` · ETA ${formatEta(p.etaMs)}` : "";
              status.textContent = `Native · ${p.completed} / ${p.total} plies${etaPart}${extras.length ? ` (${extras.join(", ")})` : ""}`;
            },
          });
          activeMode = "idle";
          runBtn.disabled = false;
          cancelBtn.disabled = true;
          const label = outcome.engineName || "Stockfish";
          workerBadge.textContent = `Engine: Native (${label})`;
          if (outcome.cancelled) {
            status.textContent = `Cancelled (${label}) at ${outcome.stats.completed} / ${outcome.stats.total} plies`;
          } else {
            const s = outcome.stats;
            progressFill.style.width = "100%";
            status.textContent = `Done (${label}) · ${s.completed} / ${s.total} plies in ${(s.elapsedMs / 1000).toFixed(1)}s (${s.cacheHits} cached, ${s.skipped} skipped)`;
          }
          window.dispatchEvent(new CustomEvent("ichess:pool-complete", { detail: outcome }));
          return;
        } catch (_) {
          // Silent seamless fallback to WASM parallel worker pool.
          activeMode = "idle";
          workerBadge.textContent = "Engine: WASM Pool";
        }
      } else {
        workerBadge.textContent = "Engine: WASM Pool";
      }

      if (typeof window.IchessWorkerPool !== "function") {
        runBtn.disabled = false;
        cancelBtn.disabled = true;
        status.textContent = "Worker pool module unavailable.";
        return;
      }

      const hasWasm = await checkEngineBinary();
      if (!hasWasm) {
        runBtn.disabled = false;
        cancelBtn.disabled = true;
        status.textContent = `Parsed ${positions.length} plies · native daemon offline & pgn/engine/torch.wasm is missing.`;
        return;
      }

      if (!pool) {
        pool = new window.IchessWorkerPool({
          workerUrl: "./engine/torch.js",
          poolSize,
          depth,
          cache: sharedCache,
        });
      }

      activeMode = "wasm";
      status.textContent = `Analyzed 0 / ${positions.length} plies · starting ${poolSize} workers...`;

      const outcome = await pool.analyzePositions(positions, {
        depth,
        onProgress(p) {
          progressFill.style.width = `${p.percent}%`;
          const extras = [];
          if (p.cacheHits > 0) extras.push(`${p.cacheHits} cached`);
          if (p.skipped > 0) extras.push(`${p.skipped} skipped`);
          const etaPart = p.completed < p.total ? ` · ETA ${formatEta(p.etaMs)}` : "";
          status.textContent = `Analyzed ${p.completed} / ${p.total} plies${etaPart}${extras.length ? ` (${extras.join(", ")})` : ""}`;
        },
      });

      activeMode = "idle";
      runBtn.disabled = false;
      cancelBtn.disabled = true;
      if (outcome.cancelled) {
        status.textContent = `Cancelled at ${outcome.stats.completed} / ${outcome.stats.total} plies`;
      } else {
        const s = outcome.stats;
        progressFill.style.width = "100%";
        status.textContent = `Done · ${s.completed} / ${s.total} plies in ${(s.elapsedMs / 1000).toFixed(1)}s (${s.cacheHits} cached, ${s.skipped} skipped)`;
      }
      window.dispatchEvent(new CustomEvent("ichess:pool-complete", { detail: outcome }));
    };

    window.IchessPgnPool = {
      parsePgnToPositions,
      getCache: () => sharedCache,
      getPool: () => pool,
      getDaemonClient: () => daemonClient,
      open: () => {
        panel.hidden = false;
        fab.hidden = true;
      },
      close: () => {
        panel.hidden = true;
        fab.hidden = false;
      },
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountPoolUi, { once: true });
  } else {
    mountPoolUi();
  }
})();
