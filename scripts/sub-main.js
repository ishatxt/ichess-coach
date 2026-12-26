// ─── iChess Coach v4 – Zero-Pause Main-World Capture Hook ───────────────────
// Runs in `"world": "MAIN"` at `document_start`.
// Replaces `chrome.debugger` completely on Lichess and World Chess using:
//   - Non-destructive `window.WebSocket` message inspection
//   - Tightly scoped `MutationObserver` on board/move-list containers only
//   - Debounced, deduplicated direct game-object hook on Chess.com
//   - Full listener/observer teardown on SPA navigation and `pagehide`

(() => {
  "use strict";

  if (window.__ichessMainHookInstalled) return;
  window.__ichessMainHookInstalled = true;

  const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const HOST = window.location.host;

  let activeCleanupFns = [];
  let lastRouteKey = window.location.pathname + window.location.search;

  function registerCleanup(fn) {
    if (typeof fn === "function") activeCleanupFns.push(fn);
  }

  function emitReset(reason = "navigation") {
    window.postMessage({ type: "ICHESS_RESET", reason }, "*");
  }

  function runCleanup() {
    const fns = activeCleanupFns;
    activeCleanupFns = [];
    for (const fn of fns) {
      try {
        fn();
      } catch (_) {}
    }
  }

  function safePost(msg) {
    try {
      window.postMessage(msg, "*");
    } catch (_) {}
  }

  function extractStartFenFromBoard(fen) {
    if (!fen || typeof fen !== "string") return START_FEN;
    const board = fen.split(" ")[0];
    const rows = board.split("/");
    if (rows.length !== 8) return START_FEN;
    const blackBackRank = rows[0];
    const whiteBackRank = blackBackRank.toUpperCase();
    return `${blackBackRank}/pppppppp/8/8/8/8/PPPPPPPP/${whiteBackRank} w KQkq - 0 1`;
  }

  function exportUciWithFen(history) {
    if (!Array.isArray(history) || history.length === 0) return "";
    const startFen = history[0].beforeFen || START_FEN;
    const moves = history
      .filter((m) => m && m.from && m.to)
      .map((m) => m.from + m.to + (m.promotion || ""))
      .join(" ");
    return moves ? `position fen ${startFen} moves ${moves}` : "";
  }

  // Track SPA route changes without polling.
  function installSpaWatcher(onRouteChange) {
    const notifyIfChanged = () => {
      const nextKey = window.location.pathname + window.location.search;
      if (nextKey === lastRouteKey) return;
      lastRouteKey = nextKey;
      emitReset("spa-navigation");
      if (typeof onRouteChange === "function") onRouteChange(nextKey);
    };

    const origPush = history.pushState;
    const origReplace = history.replaceState;
    history.pushState = function (...args) {
      const res = origPush.apply(this, args);
      notifyIfChanged();
      return res;
    };
    history.replaceState = function (...args) {
      const res = origReplace.apply(this, args);
      notifyIfChanged();
      return res;
    };
    window.addEventListener("popstate", notifyIfChanged);
    window.addEventListener("pagehide", runCleanup);

    registerCleanup(() => {
      history.pushState = origPush;
      history.replaceState = origReplace;
      window.removeEventListener("popstate", notifyIfChanged);
      window.removeEventListener("pagehide", runCleanup);
    });
  }

  // Non-destructive WebSocket hook shared by Lichess and World Chess.
  function installWebSocketTap(onFrame) {
    if (typeof window.WebSocket !== "function") return;
    if (window.WebSocket.__ichessTapped) return;

    const NativeWS = window.WebSocket;
    function TappedWebSocket(url, protocols) {
      const ws =
        protocols !== undefined
          ? new NativeWS(url, protocols)
          : new NativeWS(url);

      const handleMsg = (event) => {
        if (!event || typeof event.data !== "string") return;
        try {
          onFrame(event.data, typeof url === "string" ? url : String(url || ""));
        } catch (_) {}
      };
      ws.addEventListener("message", handleMsg);
      return ws;
    }

    TappedWebSocket.prototype = NativeWS.prototype;
    Object.setPrototypeOf(TappedWebSocket, NativeWS);
    Object.defineProperty(TappedWebSocket, "CONNECTING", { value: NativeWS.CONNECTING });
    Object.defineProperty(TappedWebSocket, "OPEN", { value: NativeWS.OPEN });
    Object.defineProperty(TappedWebSocket, "CLOSING", { value: NativeWS.CLOSING });
    Object.defineProperty(TappedWebSocket, "CLOSED", { value: NativeWS.CLOSED });
    TappedWebSocket.__ichessTapped = true;

    window.WebSocket = TappedWebSocket;
    registerCleanup(() => {
      if (window.WebSocket === TappedWebSocket) {
        window.WebSocket = NativeWS;
      }
    });
  }

  // Observe only the narrowest matching container; never observe document.body.
  function observeScopedContainer(selectors, onMutate) {
    let observer = null;
    let observedEl = null;
    let attachTimer = null;
    let debounceTimer = null;

    function trigger() {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        try {
          onMutate();
        } catch (_) {}
      }, 35);
    }

    function tryAttach() {
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el) {
          if (observedEl === el) return true;
          if (observer) observer.disconnect();
          observedEl = el;
          observer = new MutationObserver(trigger);
          observer.observe(el, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ["class", "style", "data-fen"],
          });
          return true;
        }
      }
      return false;
    }

    if (!tryAttach()) {
      let attempts = 0;
      attachTimer = setInterval(() => {
        attempts += 1;
        if (tryAttach() || attempts > 30) {
          clearInterval(attachTimer);
          attachTimer = null;
        }
      }, 400);
    }

    registerCleanup(() => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      observedEl = null;
      if (attachTimer) {
        clearInterval(attachTimer);
        attachTimer = null;
      }
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
    });

    return { reattach: tryAttach };
  }

  // ─── CHESS.COM (debounced + deduplicated game-object hook) ────────────────
  if (HOST === "www.chess.com" || HOST === "chess.com") {
    let lastSig = "";
    let debounceTimer = null;

    function getGameObject() {
      if (window.game) return window.game;
      const board = document.querySelector("wc-chess-board, .board");
      return (board && board.game) || null;
    }

    function buildPayload(force = false) {
      const game = getGameObject();
      let fenHistory = [];
      let uciHistory = "";
      let fen = START_FEN;
      let side_ = 1;
      let isGameOver = false;
      const username = (window.context && window.context.user && window.context.user.username) || null;

      if (game) {
        try {
          const hist = typeof game.getHistoryFENs === "function" ? game.getHistoryFENs(1) : [];
          if (Array.isArray(hist) && hist.length > 0) {
            fenHistory = hist.slice();
            fenHistory.unshift(extractStartFenFromBoard(hist[0]));
          }
          if (typeof game.getCurrentFullLine === "function") {
            uciHistory = exportUciWithFen(game.getCurrentFullLine());
          }
          if (typeof game.getFEN === "function") {
            fen = game.getFEN() || START_FEN;
          }
          if (typeof game.getPlayingAs === "function") {
            side_ = game.getPlayingAs() || 1;
          }
          if (typeof game.isGameOver === "function") {
            isGameOver = Boolean(game.isGameOver());
          }
        } catch (_) {}
      }

      const sig = `${fen}|${side_}|${fenHistory.length}|${uciHistory}`;
      if (!force && sig === lastSig) return;
      lastSig = sig;

      safePost({
        type: "FEN_RESPONSE",
        fen,
        side_,
        isGameOver,
        fenHistory,
        username,
        uciHistory,
      });
    }

    function movePiece(from, to, promotion = "q", moveDelay = 10) {
      const game = getGameObject();
      if (!game || typeof game.getLegalMoves !== "function") return false;
      const legal = game.getLegalMoves();
      const move = legal.find((m) => m.from === from && m.to === to);
      if (!move) return false;
      if (promotion && move.promotionTypes) {
        move.promotionType = promotion;
      }
      setTimeout(() => {
        try {
          game.move({ ...move, animate: true, userGenerated: true });
        } catch (_) {}
      }, moveDelay);
      return true;
    }

    const onWindowMessage = (event) => {
      if (event.source !== window || !event.data) return;
      if (event.data.type === "GET_FEN") {
        buildPayload(true);
      } else if (event.data.type === "MOVE") {
        const { from, to, promotion, moveDelay } = event.data;
        movePiece(from, to, promotion, moveDelay);
      }
    };
    window.addEventListener("message", onWindowMessage);

    const scoped = observeScopedContainer(
      ["wc-chess-board", ".board", "wc-simple-move-list"],
      () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          debounceTimer = null;
          buildPayload(false);
        }, 40);
      },
    );

    installSpaWatcher(() => {
      lastSig = "";
      scoped.reattach();
    });

    registerCleanup(() => {
      window.removeEventListener("message", onWindowMessage);
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
    });
  }

  // ─── LICHESS (WebSocket tap + scoped move-list observer, zero debugger) ────
  if (HOST === "lichess.org" || HOST === "www.lichess.org") {
    let lastFen = "";
    let lastUciSig = "";
    let isGameOver = false;
    let lastUciMoves = [];
    let moveHistorySan = [];
    let soundPatched = false;
    let soundTimer = null;

    function normalizeLichessFen(rawFen, ply) {
      if (!rawFen || typeof rawFen !== "string") return "";
      const parts = rawFen.trim().split(/\s+/);
      if (parts.length >= 4) return rawFen.trim();
      const sideToMove = typeof ply === "number" ? (ply % 2 === 0 ? "w" : "b") : "w";
      return `${parts[0]} ${sideToMove} - - 0 1`;
    }

    function readDomSanMoves() {
      const list = document.querySelector("l4x, .moves, .analyse__moves");
      if (!list) return [];
      const nodes = list.querySelectorAll("kwdb, move");
      const out = [];
      for (const n of nodes) {
        const txt = (n.textContent || "").trim();
        if (txt && txt !== "..." && !/^\d+\.?$/.test(txt)) {
          out.push(txt);
        }
      }
      return out;
    }

    function readOrientationSide() {
      const wrap = document.querySelector(".cg-wrap");
      return wrap && wrap.classList.contains("orientation-black") ? "black" : "white";
    }

    function emitState({ fen, uciMoves, sanMoves, ply, gameOver } = {}) {
      if (typeof gameOver === "boolean") isGameOver = gameOver;
      if (fen) {
        const normalized = normalizeLichessFen(fen, ply);
        if (normalized && normalized !== lastFen) {
          lastFen = normalized;
          safePost({
            type: "FEN_RESPONSE",
            fen: lastFen,
            side_: readOrientationSide() === "black" ? 2 : 1,
            isGameOver,
          });
        }
      }

      const nextUci = Array.isArray(uciMoves) && uciMoves.length > 0 ? uciMoves : lastUciMoves;
      const nextSan = Array.isArray(sanMoves) && sanMoves.length > 0 ? sanMoves : readDomSanMoves();
      const sig = `${nextUci.join(" ")}|${nextSan.join(" ")}`;
      if ((nextUci.length > 0 || nextSan.length > 0) && sig !== lastUciSig) {
        lastUciSig = sig;
        lastUciMoves = nextUci.slice();
        moveHistorySan = nextSan.slice();
        safePost({
          type: "ICHESS_HISTORY",
          site: "lichess",
          fen: lastFen || "",
          uciMoves: nextUci,
          sanMoves: nextSan,
          isGameOver,
          side: readOrientationSide(),
        });
      }
    }

    function handleLichessWsFrame(raw) {
      if (!raw || raw[0] !== "{") return;
      const msg = JSON.parse(raw);
      if (!msg || typeof msg !== "object") return;

      // Full game snapshot or move payload
      if (msg.t === "move" && msg.d) {
        const d = msg.d;
        const gameOver = Boolean(d.status && (d.status.name === "mate" || d.status.name === "draw" || d.status.name === "resign"));
        if (d.uci && typeof d.uci === "string") {
          const updated = lastUciMoves.slice();
          if (typeof d.ply === "number" && d.ply > 0) {
            updated.length = d.ply - 1;
          }
          updated.push(d.uci);
          emitState({ fen: d.fen, uciMoves: updated, ply: d.ply, gameOver });
        } else if (d.fen) {
          emitState({ fen: d.fen, ply: d.ply, gameOver });
        }
        return;
      }

      if (msg.t === "crowd" || msg.t === "clockInc" || msg.t === "p") return;

      if (msg.d && typeof msg.d === "object") {
        const d = msg.d;
        if (Array.isArray(d.steps)) {
          const uciMoves = d.steps.map((s) => s && s.uci).filter(Boolean);
          const sanMoves = d.steps.map((s) => s && s.san).filter(Boolean);
          const lastStep = d.steps[d.steps.length - 1];
          emitState({
            fen: (lastStep && lastStep.fen) || d.fen,
            uciMoves,
            sanMoves,
            ply: lastStep ? lastStep.ply : d.ply,
          });
        } else if (d.fen && (d.lastMove || d.ply !== undefined)) {
          emitState({ fen: d.fen, ply: d.ply });
        }
      }
    }

    function patchSoundMoveFallback() {
      if (soundPatched) return true;
      if (typeof window.site === "undefined" || !window.site || !window.site.sound || !window.site.sound.move) {
        return false;
      }
      const origMove = window.site.sound.move;
      window._originalMove = origMove;
      window.site.sound.move = function (x) {
        if (x && x.fen) {
          const gameOver = Boolean(
            x.status && (x.status.name === "draw" || x.status.name === "mate"),
          );
          emitState({ fen: x.fen, ply: x.ply, gameOver });
        }
        return origMove.call(this, x);
      };
      soundPatched = true;
      return true;
    }

    installWebSocketTap(handleLichessWsFrame);

    if (!patchSoundMoveFallback()) {
      let tries = 0;
      soundTimer = setInterval(() => {
        tries += 1;
        if (patchSoundMoveFallback() || tries > 25) {
          clearInterval(soundTimer);
          soundTimer = null;
        }
      }, 300);
    }

    const scoped = observeScopedContainer(
      ["l4x", "rm6", ".analyse__moves", ".round__app__table"],
      () => {
        const sanMoves = readDomSanMoves();
        if (sanMoves.length > 0 && sanMoves.length !== moveHistorySan.length) {
          emitState({ sanMoves });
        }
      },
    );

    const onWindowMessage = (event) => {
      if (event.source !== window || !event.data) return;
      if (event.data.type === "FEN") {
        safePost({
          type: "FEN_RESPONSE",
          fen: lastFen || START_FEN,
          side_: readOrientationSide() === "black" ? 2 : 1,
          isGameOver,
        });
      } else if (event.data.type === "stop" && window._originalMove && window.site && window.site.sound) {
        window.site.sound.move = window._originalMove;
        delete window._originalMove;
        soundPatched = false;
      }
    };
    window.addEventListener("message", onWindowMessage);

    installSpaWatcher(() => {
      lastFen = "";
      lastUciSig = "";
      lastUciMoves = [];
      moveHistorySan = [];
      isGameOver = false;
      scoped.reattach();
    });

    registerCleanup(() => {
      window.removeEventListener("message", onWindowMessage);
      if (soundTimer) {
        clearInterval(soundTimer);
        soundTimer = null;
      }
      if (window._originalMove && window.site && window.site.sound) {
        window.site.sound.move = window._originalMove;
        delete window._originalMove;
      }
    });
  }

  // ─── WORLD CHESS (WebSocket tap + scoped observer, zero debugger) ──────────
  if (HOST === "worldchess.com" || HOST === "www.worldchess.com") {
    let lastFen = "";
    let lastSig = "";
    let lastMoves = [];

    function readSide() {
      const board = document.querySelector("cg-board");
      if (!board) return "white";
      const t = (board.style && board.style.transform) || "";
      if (t.includes("rotate(180deg)")) return "black";
      const wrap = board.closest(".cg-wrap");
      if (wrap && wrap.classList.contains("orientation-black")) return "black";
      return "white";
    }

    function readDomMoves() {
      const container = document.querySelector(
        '[data-component="GameMoves"], [class*="movesList"], [class*="Moves"]',
      );
      if (!container) return [];
      const tokens = (container.innerText || "")
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
      return tokens;
    }

    function emitWorldChess({ fen, sanMoves, uciMoves } = {}) {
      if (fen && fen !== lastFen) {
        lastFen = fen;
        safePost({
          type: "FEN_RESPONSE",
          fen,
          side_: readSide() === "black" ? 2 : 1,
          isGameOver: false,
        });
      }

      const nextSan = Array.isArray(sanMoves) && sanMoves.length > 0 ? sanMoves : readDomMoves();
      const nextUci = Array.isArray(uciMoves) ? uciMoves : [];
      const sig = `${fen || ""}|${nextUci.join(" ")}|${nextSan.join(" ")}`;
      if ((nextSan.length > 0 || nextUci.length > 0) && sig !== lastSig) {
        lastSig = sig;
        lastMoves = nextSan.slice();
        safePost({
          type: "ICHESS_HISTORY",
          site: "worldchess",
          fen: lastFen || "",
          sanMoves: nextSan,
          uciMoves: nextUci,
          side: readSide(),
        });
      }
    }

    function handleWorldChessFrame(raw) {
      if (!raw || raw[0] !== "{") return;
      const msg = JSON.parse(raw);
      if (!msg || typeof msg !== "object") return;

      const payload = msg.data || msg.payload || msg;
      const fen =
        (payload && typeof payload.fen === "string" && payload.fen) ||
        (payload && payload.game && typeof payload.game.fen === "string" && payload.game.fen) ||
        null;

      let sanMoves = null;
      if (payload && Array.isArray(payload.moves)) {
        sanMoves = payload.moves
          .map((m) => (typeof m === "string" ? m : m && (m.san || m.notation || m.move)))
          .filter(Boolean);
      }
      if (fen || (sanMoves && sanMoves.length > 0)) {
        emitWorldChess({ fen, sanMoves });
      }
    }

    installWebSocketTap(handleWorldChessFrame);

    const scoped = observeScopedContainer(
      ['[data-component="GameMoves"]', '[class*="movesList"]', "cg-board"],
      () => {
        const moves = readDomMoves();
        if (moves.length > 0 && moves.length !== lastMoves.length) {
          emitWorldChess({ sanMoves: moves });
        }
      },
    );

    installSpaWatcher(() => {
      lastFen = "";
      lastSig = "";
      lastMoves = [];
      scoped.reattach();
    });
  }
})();
