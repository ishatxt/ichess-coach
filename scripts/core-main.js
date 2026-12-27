// ─── iChess Coach v4 – Main Site Logic ─────────────────────────────────────
// Loaded last. Depends on globals from core.js, ui-shell.js, core-engine.js.
// Zero-pause capture via world:MAIN sub-main.js (no chrome.debugger).
// Direct offscreen cached audio via IchessEngineHub.playAudio().

let _ichessStarted = false;

function shouldRunKomodo() {
  return Boolean(
    config && (config.showEval || config.showEngineLines || config.onlyShowEval),
  );
}

function isCustomCoachSelected() {
  return Boolean(
    config &&
      typeof IchessCustomCoach !== "undefined" &&
      IchessCustomCoach.isCustomCoachId(config.coach),
  );
}

function shouldRunTorch() {
  return Boolean(
    config &&
      (isCustomCoachSelected() ||
        (typeof config.coach === "number" && config.coach < 988) ||
        config.moveClassification),
  );
}

function buildUciCommandFromMoves(uciMoves = [], sanMoves = []) {
  const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  if (Array.isArray(uciMoves) && uciMoves.length > 0) {
    return {
      uciCommand: `position fen ${START_FEN} moves ${uciMoves.join(" ")}`,
      lastFen: "",
      ply: uciMoves.length,
    };
  }
  if (!Array.isArray(sanMoves) || sanMoves.length === 0 || typeof Chess !== "function") {
    return null;
  }
  const chess = new Chess();
  const playedUci = [];
  for (const san of sanMoves) {
    try {
      const m = chess.move(san, { sloppy: true });
      if (!m) break;
      playedUci.push(m.from + m.to + (m.promotion || ""));
    } catch (_) {
      break;
    }
  }
  if (playedUci.length === 0) return null;
  return {
    uciCommand: `position fen ${START_FEN} moves ${playedUci.join(" ")}`,
    lastFen: chess.fen(),
    ply: playedUci.length,
  };
}

function buildModernEvalBar(boardContainer, initialScore = "0.0", initialColor = "white", offsetLeft = "0px") {
  if (!boardContainer || !boardContainer.parentNode) return null;
  const existing = document.querySelector("#customEval");
  if (existing) existing.remove();

  const barWidth = Math.max(20, Math.min(30, Math.round((boardContainer.offsetWidth || 500) * 0.048)));
  const barHeight = boardContainer.offsetHeight || boardContainer.offsetWidth || 500;

  const evalContainer = document.createElement("div");
  evalContainer.id = "customEval";
  evalContainer.style.position = "relative";
  evalContainer.style.width = `${barWidth}px`;
  evalContainer.style.height = `${barHeight}px`;
  evalContainer.style.marginRight = "8px";
  evalContainer.style.left = offsetLeft;
  evalContainer.style.borderRadius = "6px";
  evalContainer.style.overflow = "hidden";
  evalContainer.style.border = "1px solid rgba(255,255,255,0.14)";
  evalContainer.style.background = "#181a20";
  evalContainer.style.boxShadow = "0 6px 20px rgba(0,0,0,0.3)";
  evalContainer.style.flexShrink = "0";
  evalContainer.style.zIndex = "20";

  const topBar = document.createElement("div");
  const bottomBar = document.createElement("div");
  [topBar, bottomBar].forEach((bar) => {
    bar.style.position = "absolute";
    bar.style.left = "0";
    bar.style.right = "0";
    bar.style.transition = "height 0.28s cubic-bezier(0.22, 1, 0.36, 1)";
  });
  topBar.style.top = "0";
  bottomBar.style.bottom = "0";

  const scoreText = document.createElement("div");
  scoreText.style.position = "absolute";
  scoreText.style.left = "50%";
  scoreText.style.transform = "translateX(-50%)";
  scoreText.style.fontFamily = 'ui-monospace, SFMono-Regular, "Space Mono", monospace';
  scoreText.style.fontSize = "9.5px";
  scoreText.style.fontWeight = "700";
  scoreText.style.fontVariantNumeric = "tabular-nums";
  scoreText.style.pointerEvents = "none";
  scoreText.style.letterSpacing = "-0.02em";
  scoreText.style.whiteSpace = "nowrap";

  evalContainer.appendChild(topBar);
  evalContainer.appendChild(bottomBar);
  evalContainer.appendChild(scoreText);

  const parentStyle = window.getComputedStyle(boardContainer.parentNode);
  if (parentStyle.display !== "flex") {
    boardContainer.parentNode.style.display = "flex";
    boardContainer.parentNode.style.alignItems = "stretch";
  }
  boardContainer.parentNode.insertBefore(evalContainer, boardContainer);

  function parseScore(scoreStr) {
    if (!scoreStr) return { score: 0, mate: false };
    const trimmed = String(scoreStr).trim();
    if (trimmed.startsWith("#")) {
      return { score: parseFloat(trimmed.slice(1)) || 0, mate: true };
    }
    return { score: parseFloat(trimmed.replace("+", "")) || 0, mate: false };
  }

  function update(scoreStr, color = "white") {
    let { score, mate } = parseScore(scoreStr);
    let percent = 50;

    if (mate) {
      const sign = score >= 0 ? "+" : "-";
      scoreText.textContent = `M${sign === "-" ? "-" : ""}${Math.abs(score)}`;
      percent =
        (score > 0 && color === "white") || (score < 0 && color === "black")
          ? 100
          : 0;
    } else {
      const sign = score > 0 ? "+" : "";
      scoreText.textContent = `${sign}${score.toFixed(1)}`;
      if (color === "black") score = -score;
      percent = Math.max(6, Math.min(94, 50 + (score / 7) * 44));
    }

    if (color === "white") {
      bottomBar.style.background = "#edeae2";
      topBar.style.background = "#1b1e24";
    } else {
      bottomBar.style.background = "#1b1e24";
      topBar.style.background = "#edeae2";
    }
    bottomBar.style.height = `${percent}%`;
    topBar.style.height = `${100 - percent}%`;

    const labelOnLight = (percent >= 50 && color === "white") || (percent < 50 && color === "black");
    scoreText.style.bottom = percent >= 50 ? "5px" : "auto";
    scoreText.style.top = percent < 50 ? "5px" : "auto";
    scoreText.style.color = labelOnLight ? "#1b1e24" : "#f3f4f6";
  }

  function syncSize() {
    const nextH = boardContainer.offsetHeight || boardContainer.offsetWidth;
    if (nextH > 0) evalContainer.style.height = `${nextH}px`;
  }

  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(syncSize) : null;
  if (ro) ro.observe(boardContainer);

  update(initialScore, initialColor);
  return {
    update,
    destroy() {
      if (ro) ro.disconnect();
      evalContainer.remove();
    },
  };
}

function handleCoachResult(result, getSide, statObj, shouldApply, extraCtx = {}) {
  if (!result || (typeof shouldApply === "function" && !shouldApply())) return;

  if (isCustomCoachSelected()) {
    // Suppress Torch stock audio/subtitle; hand tactical analysis to custom coach runtime
    hideSubtitle();
    IchessCustomCoach.handleMove(
      {
        fenBefore: extraCtx.fenBefore || "",
        fenAfter: result.fen || extraCtx.fenAfter || "",
        moveLan: result.moveLan || "",
        classification: result.classificationName || "",
        playerColor: getSide(),
      },
      config,
    );
  } else {
    if (config.speach && result.urlAudio) {
      IchessEngineHub.playAudio(result.urlAudio);
    }
    showSubtitle(result.sentence);
  }

  if (statObj && typeof statObj.update === "function") {
    statObj.update({
      side: getSide(),
      whiteAcc: result.whiteAccuracy,
      blackAcc: result.blackAccuracy,
      whiteElo: result.whiteElo,
      blackElo: result.blackElo,
      statW: stat_0_white,
      statB: stat_0_black,
      displayMode: 2,
    });
  }

  if (config.moveClassification && result.moveLan && result.moveLan.length >= 4) {
    const svg = classificationSVG[result.classificationName];
    if (svg) {
      placeSVGOnBoard(getSide(), result.moveLan.slice(2, 4), svg);
    }
  }
}

const start = () => {
  if (_ichessStarted) return;
  _ichessStarted = true;

  const host = window.location.host;
  const isChessCom = host === "www.chess.com" || host === "chess.com";
  const isLichess = host === "lichess.org" || host === "www.lichess.org";
  const isWorldChess = host === "worldchess.com" || host === "www.worldchess.com";

  if (!isChessCom && !isLichess && !isWorldChess) return;

  let fen_ = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  let lastFEN = "";
  let lastHistorySig = "";
  let uciHistory = "";
  let side_index = 1;
  let evalObj = null;
  let statObj = null;
  let pollTimer = null;

  function getSide() {
    if (isChessCom) return side_index === 2 ? "black" : "white";
    if (isLichess) {
      const wrap = document.querySelector(".cg-wrap");
      return wrap && wrap.classList.contains("orientation-black") ? "black" : "white";
    }
    const cgBoard = document.querySelector("cg-board");
    if (cgBoard && cgBoard.style.transform && cgBoard.style.transform.includes("rotate(180deg)")) {
      return "black";
    }
    const wrap = cgBoard && cgBoard.closest ? cgBoard.closest(".cg-wrap") : null;
    if (wrap && wrap.classList.contains("orientation-black")) return "black";
    return "white";
  }

  function getElo(side) {
    const isWhite = side.toLowerCase() === "white";
    if (isChessCom) {
      const players = document.querySelectorAll(".player-playerContent");
      if (players.length < 2) return null;
      const extract = (txt) => {
        const m = (txt || "").match(/\((\d+)\)/);
        return m ? parseInt(m[1], 10) : null;
      };
      const top = extract(players[0].innerText);
      const bottom = extract(players[1].innerText);
      return isWhite ? { white: bottom, black: top } : { white: top, black: bottom };
    }
    if (isLichess) {
      const ratings = document.querySelectorAll("rating");
      if (ratings.length < 2) return null;
      const top = parseInt(ratings[0].innerText, 10) || null;
      const bottom = parseInt(ratings[1].innerText, 10) || null;
      return isWhite ? { white: bottom, black: top } : { white: top, black: bottom };
    }
    const info = document.querySelectorAll('[data-component="GamePlayerInfo"]');
    if (info.length < 2) return null;
    const extractWc = (txt) => {
      const m = (txt || "").match(/\n(\d+)$/);
      return m ? parseInt(m[1], 10) : null;
    };
    const top = extractWc(info[0].innerText);
    const bottom = extractWc(info[1].innerText);
    return isWhite ? { white: bottom, black: top } : { white: top, black: bottom };
  }

  function getBoardForEvalBar() {
    if (isChessCom) return document.querySelector(".board");
    return document.querySelector("cg-board");
  }

  function ensureEvalBar() {
    if (!config.showEval) {
      if (evalObj && typeof evalObj.destroy === "function") evalObj.destroy();
      const el = document.querySelector("#customEval");
      if (el) el.remove();
      evalObj = null;
      return;
    }
    if (!document.querySelector("#customEval")) {
      const board = getBoardForEvalBar();
      if (board) {
        evalObj = buildModernEvalBar(
          board,
          "0.0",
          getSide(),
          isLichess ? "-42px" : isWorldChess ? "-8px" : "0px",
        );
      }
    }
  }
  window.__ichessEnsureEvalBar = ensureEvalBar;

  function syncAccuracyWidget() {
    const wantsWidget = Boolean(
      config.showAccWidget &&
        (isCustomCoachSelected() || (typeof config.coach === "number" && config.coach < 998)),
    );
    const exists =
      typeof IchessUI !== "undefined"
        ? IchessUI.hasAccuracyWidget()
        : Boolean(document.querySelector("#acc-widget"));

    if (wantsWidget && !exists) {
      statObj = createSimpleAccuracyDisplay(0, 0, 0, 0, getSide());
    } else if (!wantsWidget && exists) {
      if (typeof IchessUI !== "undefined") IchessUI.removeAccuracyWidget();
      const el = document.querySelector("#acc-widget");
      if (el) el.remove();
      statObj = null;
    }
  }

  function runKomodoIfNeeded() {
    if (!shouldRunKomodo() || !fen_) return;
    const mySide = getSide();
    const turn = fen_.split(" ")[1];
    if ((mySide === "white" && turn !== "w") || (mySide === "black" && turn !== "b")) {
      return;
    }
    const targetFen = fen_;
    engine.getMovesByFen(targetFen, mySide).then((moves) => {
      if (targetFen !== fen_) return;
      keyMove = moves;
      if (moves.length > 0 && evalObj) {
        evalObj.update(moves[0].eval, mySide);
      }
      if (moves.length > 0 && typeof IchessCustomCoach !== "undefined") {
        IchessCustomCoach.updateEvalSnapshot(moves[0].eval, mySide);
      }
    });
  }

  function resetGameState() {
    lastFEN = "";
    lastHistorySig = "";
    uciHistory = "";
    clearHint();
    clearHighlightSquares();
    hideSubtitle();
    if (typeof IchessCustomCoach !== "undefined") {
      IchessCustomCoach.resetGame();
    }
    IchessEngineHub.stopAudio();
    IchessEngineHub.cancel("all");
  }

  function onNewPosition(nextFen, nextUciCommand = "") {
    if (!nextFen || nextFen === lastFEN) return;
    const prevFen = lastFEN;
    lastFEN = nextFen;
    fen_ = nextFen;
    clearHint();
    clearHighlightSquares();
    IchessEngineHub.stopAudio();
    if (typeof IchessCustomCoach !== "undefined") {
      IchessCustomCoach.stopAudio();
      if (prevFen) IchessCustomCoach.recordFenBefore(prevFen);
    }

    if (nextUciCommand && shouldRunTorch() && coach) {
      const elo = getElo(getSide());
      const whiteElo = elo?.white || 3200;
      const blackElo = elo?.black || 3200;
      coach
        .getChat(nextUciCommand, getSide(), whiteElo, blackElo)
        .then((result) =>
          handleCoachResult(result, getSide, statObj, () => lastFEN === nextFen, {
            fenBefore: prevFen,
            fenAfter: nextFen,
          }),
        );
    }

    runKomodoIfNeeded();
  }

  // Listen to zero-pause messages from world:MAIN `sub-main.js`.
  const onWindowMessage = (event) => {
    if (event.source !== window || !event.data) return;
    const msg = event.data;

    if (msg.type === "ICHESS_RESET") {
      resetGameState();
      return;
    }

    if (msg.type === "FEN_RESPONSE") {
      if (msg.side_ !== undefined) side_index = msg.side_;
      if (msg.username) userName = msg.username;
      if (typeof msg.uciHistory === "string") uciHistory = msg.uciHistory;
      if (msg.fen && msg.fen !== lastFEN) {
        onNewPosition(msg.fen, isChessCom ? uciHistory : "");
      }
      return;
    }

    if (msg.type === "ICHESS_HISTORY") {
      const built = buildUciCommandFromMoves(msg.uciMoves, msg.sanMoves);
      if (!built) return;
      const sig = `${built.ply}|${built.uciCommand}`;
      if (sig === lastHistorySig) return;
      lastHistorySig = sig;
      const prevFen = lastFEN;
      const nextFen = msg.fen || built.lastFen || fen_;
      lastFEN = nextFen;
      fen_ = nextFen;
      clearHint();
      clearHighlightSquares();
      IchessEngineHub.stopAudio();
      if (typeof IchessCustomCoach !== "undefined") {
        IchessCustomCoach.stopAudio();
        if (prevFen) IchessCustomCoach.recordFenBefore(prevFen);
      }

      if (shouldRunTorch() && coach) {
        const elo = getElo(getSide());
        coach
          .getChat(built.uciCommand, getSide(), elo?.white || 3200, elo?.black || 3200)
          .then((result) =>
            handleCoachResult(result, getSide, statObj, () => lastHistorySig === sig, {
              fenBefore: prevFen,
              fenAfter: nextFen,
            }),
          );
      }

      runKomodoIfNeeded();
    }
  };
  window.addEventListener("message", onWindowMessage);

  const onKeyUp = (e) => {
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) {
      return;
    }
    if (e.key === config.key) {
      toggleCoachMenu();
    }
  };
  window.addEventListener("keyup", onKeyUp);

  const onStorageChanged = (changes, area) => {
    if (area !== "local" || !changes.chessConfig) return;
    const oldConfig = changes.chessConfig.oldValue;
    const newConfig = changes.chessConfig.newValue;
    if (!newConfig) return;

    if (!oldConfig || oldConfig.coach !== newConfig.coach) {
      onCoachChanged(newConfig.coach);
    }

    config = { ...config, ...newConfig };
    if (!config.speach && typeof IchessCustomCoach !== "undefined") {
      IchessCustomCoach.stopAudio();
    }
    if (!config.showSubtitles && typeof IchessUI !== "undefined" && typeof IchessUI.hideCoachBubble === "function") {
      IchessUI.hideCoachBubble();
    }
    if (typeof IchessUI !== "undefined") {
      IchessUI.setTheme(config.menuTheme || "dark");
    }
    if (typeof syncCoachInstance === "function") {
      syncCoachInstance();
    }
    if (shouldRunKomodo()) {
      engine.updateConfig(config.lines, config.depth, config.style, config.elo);
    }

    if (
      typeof IchessEngineHub !== "undefined" &&
      typeof IchessEngineHub.updateDaemonConfig === "function" &&
      (!oldConfig ||
        oldConfig.engineBackend !== newConfig.engineBackend ||
        oldConfig.daemonUrl !== newConfig.daemonUrl ||
        oldConfig.daemonThreads !== newConfig.daemonThreads ||
        oldConfig.daemonHashMb !== newConfig.daemonHashMb)
    ) {
      IchessEngineHub.updateDaemonConfig({
        engineBackend: config.engineBackend,
        daemonUrl: config.daemonUrl,
        daemonThreads: config.daemonThreads,
        daemonHashMb: config.daemonHashMb,
      });
    }

    ensureEvalBar();
    syncAccuracyWidget();
    clearHighlightSquares();
    runKomodoIfNeeded();
  };
  chrome.storage.onChanged.addListener(onStorageChanged);

  // Lightweight UI/state reconciliation loop (Chess.com pulls FEN lazily when idle).
  pollTimer = setInterval(() => {
    if (lastUrl !== window.location.pathname) {
      lastUrl = window.location.pathname;
      isGameOverFlag = true;
      resetGameState();
    }
    if (isChessCom) {
      window.postMessage({ type: "GET_FEN" }, "*");
    } else if (isLichess && document.querySelector("#user_tag")) {
      userName = document.querySelector("#user_tag").innerText;
    }
    ensureEvalBar();
    syncAccuracyWidget();
  }, Math.max(250, interval * 3));

  window.addEventListener("pagehide", () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    window.removeEventListener("message", onWindowMessage);
    window.removeEventListener("keyup", onKeyUp);
    chrome.storage.onChanged.removeListener(onStorageChanged);
    if (evalObj && typeof evalObj.destroy === "function") evalObj.destroy();
    if (typeof IchessUI !== "undefined") IchessUI.removeAccuracyWidget();
    IchessEngineHub.stopAudio();
    IchessEngineHub.cancel("all");
  });
};

// Update notice rendered cleanly inside the Shadow DOM shell.
(function showUpdateBanner() {
  chrome.storage.local.get(["updateAvailable", "latestVersion"], (result) => {
    if (!result || !result.updateAvailable) return;
    const version = result.latestVersion || "?";
    if (typeof IchessUI !== "undefined") {
      IchessUI.showUpdateBanner(
        version,
        "https://github.com/ishatxt/ichess-coach/releases/latest",
      );
    }
  });
})();
