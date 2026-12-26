// iChess Coach Showcase — Vanilla JS interactivity + GSAP/ScrollTrigger + Lenis
(() => {
  "use strict";

  const reducedMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ── 1. Theme Toggle (zero-FOUC localStorage synced) ─────────────────────────
  const themeBtn = document.getElementById("theme-toggle");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const cur =
        document.documentElement.getAttribute("data-theme") === "light"
          ? "light"
          : "dark";
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try {
        localStorage.setItem("ichess-theme", next);
      } catch (_) {}
    });
  }

  // ── 2. Crisp Inline SVG Chess Pieces ─────────────────────────────────────────
  const PIECE_SVGS = {
    wk: `<g stroke="#1a1a1a" stroke-width="1.6" stroke-linejoin="round"><path fill="#f7f4ec" d="M22.5 11.63V6M20 8h5M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/><path fill="#f7f4ec" d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"/><path fill="none" d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0"/></g>`,
    wq: `<g stroke="#1a1a1a" stroke-width="1.5" stroke-linejoin="round" fill="#f7f4ec"><circle cx="6" cy="12" r="2"/><circle cx="14" cy="9" r="2"/><circle cx="22.5" cy="8" r="2"/><circle cx="31" cy="9" r="2"/><circle cx="39" cy="12" r="2"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-14V25L7 14l2 12z"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/></g>`,
    wr: `<g stroke="#1a1a1a" stroke-width="1.5" stroke-linejoin="round" fill="#f7f4ec"><path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5"/><path d="M34 14l-3 3H14l-3-3"/><path d="M31 17v12.5H14V17"/><path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/><path fill="none" d="M11 14h23"/></g>`,
    wb: `<g stroke="#1a1a1a" stroke-width="1.5" stroke-linejoin="round" fill="#f7f4ec"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.94 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><circle cx="22.5" cy="8" r="2.5"/><path fill="none" d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5"/></g>`,
    wn: `<g stroke="#1a1a1a" stroke-width="1.5" stroke-linejoin="round" fill="#f7f4ec"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"/><circle cx="9.5" cy="25.5" r=".7" fill="#1a1a1a"/><circle cx="15" cy="15.5" r="1" fill="#1a1a1a"/></g>`,
    wp: `<path stroke="#1a1a1a" stroke-width="1.5" fill="#f7f4ec" d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"/>`,
    bk: `<g stroke="#111" stroke-width="1.5" stroke-linejoin="round"><path fill="none" stroke="#111" d="M22.5 11.63V6M20 8h5"/><path fill="#23262d" d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/><path fill="#23262d" d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"/><path fill="none" stroke="#dcd6c8" stroke-width="1.1" d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0"/></g>`,
    bq: `<g stroke="#111" stroke-width="1.5" stroke-linejoin="round" fill="#23262d"><circle cx="6" cy="12" r="2"/><circle cx="14" cy="9" r="2"/><circle cx="22.5" cy="8" r="2"/><circle cx="31" cy="9" r="2"/><circle cx="39" cy="12" r="2"/><path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-14V25L7 14l2 12z"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path fill="none" stroke="#dcd6c8" stroke-width="1.1" d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0"/></g>`,
    br: `<g stroke="#111" stroke-width="1.5" stroke-linejoin="round" fill="#23262d"><path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5"/><path d="M34 14l-3 3H14l-3-3"/><path d="M31 17v12.5H14V17"/><path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/><path fill="none" stroke="#dcd6c8" stroke-width="1.1" d="M12 35.5h21M13 31.5h19M14 29.5h17M14 16.5h17M11 14h23"/></g>`,
    bb: `<g stroke="#111" stroke-width="1.5" stroke-linejoin="round" fill="#23262d"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.94 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><circle cx="22.5" cy="8" r="2.5"/><path fill="none" stroke="#dcd6c8" stroke-width="1.1" d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5"/></g>`,
    bn: `<g stroke="#111" stroke-width="1.5" stroke-linejoin="round" fill="#23262d"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"/><circle cx="9.5" cy="25.5" r=".8" fill="#dcd6c8"/><circle cx="15" cy="15.5" r="1.1" fill="#dcd6c8"/></g>`,
    bp: `<path stroke="#111" stroke-width="1.5" fill="#23262d" d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"/>`,
  };

  function pieceMarkup(code) {
    const inner = PIECE_SVGS[code] || "";
    return `<svg viewBox="0 0 45 45" aria-hidden="true">${inner}</svg>`;
  }

  // ── 3. Interactive Greek Gift Board Demo ────────────────────────────────────
  const BOARD_STEPS = [
    {
      fen: "r1bq1rk1/pp1n1ppp/2n1p3/3pP3/3P4/2NB1N2/PP3PPP/R1BQ1RK1 w",
      moveLabel: "Starting Position",
      evalScore: "+0.3",
      evalPct: 52,
      accuracy: "91.8%",
      comment: "Quiet French structure — spot the classical Greek Gift sacrifice hiding on h7.",
      from: null,
      to: null,
      badge: null,
      pieces: {
        a8: "br", c8: "bb", d8: "bq", f8: "br", g8: "bk",
        a7: "bp", b7: "bp", d7: "bn", f7: "bp", g7: "bp", h7: "bp",
        c6: "bn", e6: "bp",
        d5: "bp", e5: "wp",
        d4: "wp",
        c3: "wn", d3: "wb", f3: "wn",
        a2: "wp", b2: "wp", f2: "wp", g2: "wp", h2: "wp",
        a1: "wr", c1: "wb", d1: "wq", f1: "wr", g1: "wk",
      },
    },
    {
      fen: "r1bq1rk1/pp1n1ppB/2n1p3/3pP3/3P4/2N2N2/PP3PPP/R1BQ1RK1 b",
      moveLabel: "1. Bxh7+  (Brilliant)",
      evalScore: "+6.4",
      evalPct: 84,
      accuracy: "96.4%",
      comment: "BOOM! Classical Greek Gift — sacrificing the bishop to blow open Black’s king.",
      from: "d3",
      to: "h7",
      badge: { text: "!!", color: "#22C58B", square: "h7" },
      pieces: {
        a8: "br", c8: "bb", d8: "bq", f8: "br", g8: "bk",
        a7: "bp", b7: "bp", d7: "bn", f7: "bp", g7: "bp", h7: "wb",
        c6: "bn", e6: "bp",
        d5: "bp", e5: "wp",
        d4: "wp",
        c3: "wn", f3: "wn",
        a2: "wp", b2: "wp", f2: "wp", g2: "wp", h2: "wp",
        a1: "wr", c1: "wb", d1: "wq", f1: "wr", g1: "wk",
      },
    },
    {
      fen: "r1bq1r2/pp1n1ppk/2n1p3/3pP3/3P4/2N2N2/PP3PPP/R1BQ1RK1 w",
      moveLabel: "1... Kxh7  (Forced)",
      evalScore: "+6.8",
      evalPct: 86,
      accuracy: "96.4%",
      comment: "Black accepts the sacrifice, but now the h-file and g5 square belong to White.",
      from: "g8",
      to: "h7",
      badge: { text: "→", color: "#6e7685", square: "h7" },
      pieces: {
        a8: "br", c8: "bb", d8: "bq", f8: "br",
        a7: "bp", b7: "bp", d7: "bn", f7: "bp", g7: "bp", h7: "bk",
        c6: "bn", e6: "bp",
        d5: "bp", e5: "wp",
        d4: "wp",
        c3: "wn", f3: "wn",
        a2: "wp", b2: "wp", f2: "wp", g2: "wp", h2: "wp",
        a1: "wr", c1: "wb", d1: "wq", f1: "wr", g1: "wk",
      },
    },
    {
      fen: "r1bq1r2/pp1n1ppk/2n1p3/3pP1N1/3P4/2N5/PP3PPP/R1BQ1RK1 b",
      moveLabel: "2. Ng5+  (Great)",
      evalScore: "+7.9",
      evalPct: 91,
      accuracy: "97.9%",
      comment: "Check with tempo! The White queen crashes onto h5 next move with a mating net.",
      from: "f3",
      to: "g5",
      badge: { text: "!", color: "#3B82F6", square: "g5" },
      pieces: {
        a8: "br", c8: "bb", d8: "bq", f8: "br",
        a7: "bp", b7: "bp", d7: "bn", f7: "bp", g7: "bp", h7: "bk",
        c6: "bn", e6: "bp",
        d5: "bp", e5: "wp", g5: "wn",
        d4: "wp",
        c3: "wn",
        a2: "wp", b2: "wp", f2: "wp", g2: "wp", h2: "wp",
        a1: "wr", c1: "wb", d1: "wq", f1: "wr", g1: "wk",
      },
    },
  ];

  const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
  function sqToCoords(sq) {
    const col = FILES.indexOf(sq[0]);
    const row = 8 - parseInt(sq[1], 10);
    return { col, row };
  }

  const boardEl = document.getElementById("demo-board");
  const evalFillEl = document.getElementById("demo-eval-fill");
  const evalScoreEl = document.getElementById("demo-eval-score");
  const fenEl = document.getElementById("demo-fen");
  const moveLabelEl = document.getElementById("demo-move-label");
  const accEl = document.getElementById("demo-accuracy");
  const commentEl = document.getElementById("demo-commentary");
  const replayBtn = document.getElementById("demo-replay");
  const nextBtn = document.getElementById("demo-next");
  const resetBtn = document.getElementById("demo-reset");

  let stepIdx = 0;
  let squareEls = {};
  let pieceLayer = null;
  let badgeEl = null;

  function initBoard() {
    if (!boardEl) return;
    boardEl.innerHTML = "";
    squareEls = {};
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const sqName = `${FILES[c]}${8 - r}`;
        const cell = document.createElement("div");
        cell.className = `sq ${(r + c) % 2 === 0 ? "light" : "dark"}`;
        if (c === 0) {
          const rk = document.createElement("span");
          rk.className = "sq-coord rank";
          rk.textContent = String(8 - r);
          cell.appendChild(rk);
        }
        if (r === 7) {
          const fl = document.createElement("span");
          fl.className = "sq-coord file";
          fl.textContent = FILES[c];
          cell.appendChild(fl);
        }
        squareEls[sqName] = cell;
        boardEl.appendChild(cell);
      }
    }
    pieceLayer = document.createElement("div");
    pieceLayer.className = "piece-layer";
    boardEl.appendChild(pieceLayer);
    renderStep(0, true);
  }

  function renderStep(idx, instant = false) {
    stepIdx = idx;
    const step = BOARD_STEPS[idx];
    if (!boardEl || !pieceLayer || !step) return;

    Object.values(squareEls).forEach((el) => {
      el.classList.remove("from-hl", "to-hl");
    });
    if (step.from && squareEls[step.from]) squareEls[step.from].classList.add("from-hl");
    if (step.to && squareEls[step.to]) squareEls[step.to].classList.add("to-hl");

    pieceLayer.innerHTML = "";
    Object.entries(step.pieces).forEach(([sq, code]) => {
      const { col, row } = sqToCoords(sq);
      const node = document.createElement("div");
      node.className = "piece-node";
      node.innerHTML = pieceMarkup(code);
      if (!instant && step.to === sq && step.from) {
        const prev = sqToCoords(step.from);
        node.style.transform = `translate(${prev.col * 100}%, ${prev.row * 100}%)`;
        pieceLayer.appendChild(node);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            node.style.transform = `translate(${col * 100}%, ${row * 100}%)`;
          });
        });
      } else {
        node.style.transform = `translate(${col * 100}%, ${row * 100}%)`;
        pieceLayer.appendChild(node);
      }
    });

    if (badgeEl) {
      badgeEl.remove();
      badgeEl = null;
    }
    if (step.badge) {
      const { col, row } = sqToCoords(step.badge.square);
      badgeEl = document.createElement("div");
      badgeEl.className = "move-badge";
      badgeEl.textContent = step.badge.text;
      badgeEl.style.background = step.badge.color;
      // Keep badge completely inside the board edges on h-file or 8th rank.
      const leftPct = col === 7 ? col * 12.5 + 6.4 : col * 12.5 + 9.2;
      const topPct = row === 0 ? row * 12.5 + 0.6 : row * 12.5 - 1.2;
      badgeEl.style.left = `${leftPct}%`;
      badgeEl.style.top = `${topPct}%`;
      boardEl.appendChild(badgeEl);
    }

    if (evalFillEl) evalFillEl.style.height = `${step.evalPct}%`;
    if (evalScoreEl) evalScoreEl.textContent = step.evalScore;
    if (fenEl) fenEl.textContent = step.fen;
    if (moveLabelEl) moveLabelEl.textContent = step.moveLabel;
    if (accEl) accEl.textContent = step.accuracy;
    if (commentEl) commentEl.textContent = step.comment;
  }

  initBoard();
  if (replayBtn) {
    replayBtn.addEventListener("click", () => {
      renderStep(0, true);
      setTimeout(() => renderStep(1, false), 140);
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      const next = (stepIdx + 1) % BOARD_STEPS.length;
      renderStep(next, false);
    });
  }
  if (resetBtn) {
    resetBtn.addEventListener("click", () => renderStep(0, true));
  }

  // Play the signature Bxh7+ sacrifice cleanly once after landing
  if (!reducedMotion && boardEl) {
    setTimeout(() => {
      if (stepIdx === 0) renderStep(1, false);
    }, 1150);
  }

  // ── 4. Cursor-tracking specular border sheen on Bento cards ─────────────────
  document.querySelectorAll(".sheen-card").forEach((card) => {
    card.addEventListener("pointermove", (e) => {
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${e.clientX - rect.left}px`);
      card.style.setProperty("--my", `${e.clientY - rect.top}px`);
    });
  });

  // ── 5. Draggable Live Accuracy Card inside its Bento arena ──────────────────
  const dragArena = document.getElementById("drag-arena");
  const dragWidget = document.getElementById("drag-widget");
  if (dragArena && dragWidget) {
    let dragging = false;
    let ox = 0;
    let oy = 0;

    dragWidget.addEventListener("pointerdown", (e) => {
      dragging = true;
      const wRect = dragWidget.getBoundingClientRect();
      ox = e.clientX - wRect.left;
      oy = e.clientY - wRect.top;
      dragWidget.setPointerCapture(e.pointerId);
    });

    dragWidget.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const aRect = dragArena.getBoundingClientRect();
      const maxX = Math.max(0, aRect.width - dragWidget.offsetWidth - 4);
      const maxY = Math.max(0, aRect.height - dragWidget.offsetHeight - 4);
      const x = Math.min(maxX, Math.max(4, e.clientX - aRect.left - ox));
      const y = Math.min(maxY, Math.max(4, e.clientY - aRect.top - oy));
      dragWidget.style.left = `${x}px`;
      dragWidget.style.top = `${y}px`;
    });

    dragWidget.addEventListener("pointerup", (e) => {
      dragging = false;
      try {
        dragWidget.releasePointerCapture(e.pointerId);
      } catch (_) {}
    });
  }

  // ── 6. Interactive .pgn Drag-and-Drop Preview ───────────────────────────────
  const pgnDropzone = document.getElementById("pgn-dropzone");
  const pgnStatus = document.getElementById("pgn-status");

  function summarizePgnText(name, text) {
    const moveTokens = String(text || "")
      .replace(/\{[^}]*\}/g, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .match(/\b(?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|O-O-O|O-O)\b/g);
    const plies = moveTokens ? moveTokens.length : 0;
    if (pgnStatus) {
      pgnStatus.textContent =
        plies > 0
          ? `${name} · ${plies} plies ready for parallel pool`
          : `Loaded ${name} — paste a game with standard moves`;
    }
  }

  if (pgnDropzone) {
    pgnDropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      pgnDropzone.classList.add("is-over");
    });
    pgnDropzone.addEventListener("dragleave", () => {
      pgnDropzone.classList.remove("is-over");
    });
    pgnDropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      pgnDropzone.classList.remove("is-over");
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => summarizePgnText(file.name, String(reader.result || ""));
      reader.readAsText(file);
    });
    pgnDropzone.addEventListener("click", () => {
      summarizePgnText(
        "immortal_sample.pgn",
        "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O",
      );
    });
  }

  // ── 7. Interactive Move Classification Explorer ─────────────────────────────
  const CLASSIFICATIONS = {
    brilliant: {
      glyph: "!!",
      color: "#22C58B",
      title: "Brilliant Move",
      swing: "+6.10 cp swing",
      quote: "“You found a decisive piece sacrifice that shreds Black’s kingside shelter.”",
      pct: 84,
      evalText: "+0.3 → +6.4",
    },
    great: {
      glyph: "!",
      color: "#3B82F6",
      title: "Great Move",
      swing: "+2.40 cp advantage",
      quote: "“The only sharp reply that keeps your initiative intact under pressure.”",
      pct: 72,
      evalText: "+0.4 → +2.8",
    },
    best: {
      glyph: "★",
      color: "#84CC16",
      title: "Best Move",
      swing: "0.00 cp loss",
      quote: "“Top engine choice — clean development keeping every piece coordinated.”",
      pct: 62,
      evalText: "+1.1 → +1.1",
    },
    inaccuracy: {
      glyph: "?!",
      color: "#EAB308",
      title: "Inaccuracy",
      swing: "−0.85 cp slip",
      quote: "“Still playable, but central tension slipped before your rooks were connected.”",
      pct: 48,
      evalText: "+0.8 → -0.05",
    },
    mistake: {
      glyph: "?",
      color: "#F97316",
      title: "Mistake",
      swing: "−2.15 cp drop",
      quote: "“That leaves the knight undefended on e5 — a sharp counterplay chance opens.”",
      pct: 32,
      evalText: "+0.6 → -1.55",
    },
    blunder: {
      glyph: "??",
      color: "#EF4444",
      title: "Blunder",
      swing: "−5.80 cp swing",
      quote: "“Tough miss — that drops the queen to a back-rank skewer in two moves.”",
      pct: 12,
      evalText: "+1.2 → -4.6",
    },
  };

  const classPreview = document.getElementById("class-preview");
  const cpBadge = document.getElementById("cp-badge");
  const cpTitle = document.getElementById("cp-title");
  const cpSwing = document.getElementById("cp-swing");
  const cpQuote = document.getElementById("cp-quote");
  const cpEvalFill = document.getElementById("cp-eval-fill");
  const cpEvalText = document.getElementById("cp-eval-text");

  document.querySelectorAll(".class-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const key = tab.dataset.grade;
      const data = CLASSIFICATIONS[key];
      if (!data || !classPreview) return;

      document.querySelectorAll(".class-tab").forEach((t) => {
        const active = t === tab;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      });

      classPreview.classList.add("fading");
      setTimeout(() => {
        classPreview.style.setProperty("--grade-color", data.color);
        if (cpBadge) cpBadge.textContent = data.glyph;
        if (cpTitle) cpTitle.textContent = data.title;
        if (cpSwing) cpSwing.textContent = data.swing;
        if (cpQuote) cpQuote.textContent = data.quote;
        if (cpEvalFill) cpEvalFill.style.width = `${data.pct}%`;
        if (cpEvalText) cpEvalText.textContent = data.evalText;
        classPreview.classList.remove("fading");
      }, 120);
    });
  });

  // ── 8. Coaches Segmented Toggle ─────────────────────────────────────────────
  const coachStd = document.getElementById("coach-panel-standard");
  const coachCel = document.getElementById("coach-panel-celebrity");
  document.querySelectorAll("[data-coach-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.coachTab;
      document.querySelectorAll("[data-coach-tab]").forEach((t) => {
        const active = t === tab;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      });
      if (coachStd) coachStd.hidden = target !== "standard";
      if (coachCel) coachCel.hidden = target !== "celebrity";
    });
  });

  // ── 9. Installation Tabs + Copy Buttons ─────────────────────────────────────
  const installExt = document.getElementById("install-panel-ext");
  const installRust = document.getElementById("install-panel-rust");
  document.querySelectorAll("[data-install-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.installTab;
      document.querySelectorAll("[data-install-tab]").forEach((t) => {
        const active = t === tab;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      });
      if (installExt) installExt.hidden = target !== "ext";
      if (installRust) installRust.hidden = target !== "rust";
    });
  });

  document.querySelectorAll("[data-copy-target]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = document.getElementById(btn.dataset.copyTarget);
      if (!target) return;
      const text = target.textContent || "";
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied";
        btn.classList.add("copied");
        setTimeout(() => {
          btn.textContent = "Copy";
          btn.classList.remove("copied");
        }, 1600);
      } catch (_) {
        btn.textContent = "Select text";
        setTimeout(() => {
          btn.textContent = "Copy";
        }, 1400);
      }
    });
  });

  // ── 10. Animated Counters (fallback IntersectionObserver + GSAP) ────────────
  function animateCounter(el) {
    if (el.dataset.done) return;
    el.dataset.done = "1";
    const target = Number(el.dataset.target || 0);
    if (target === 0 || reducedMotion) {
      el.textContent = String(target);
      return;
    }
    const start = performance.now();
    const duration = 900;
    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = String(Math.round(target * eased));
      if (t < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  const counterEls = document.querySelectorAll(".counter");
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            animateCounter(entry.target);
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.4 },
    );
    counterEls.forEach((el) => io.observe(el));
  } else {
    counterEls.forEach(animateCounter);
  }

  // ── 11. GSAP + ScrollTrigger + Lenis Choreography (with safe fallback) ──────
  function initMotion() {
    if (reducedMotion) return;

    const hasGsap = typeof window.gsap !== "undefined";
    const hasScrollTrigger = typeof window.ScrollTrigger !== "undefined";
    const hasLenis = typeof window.Lenis !== "undefined";

    if (hasGsap && hasScrollTrigger) {
      window.gsap.registerPlugin(window.ScrollTrigger);
    }

    if (hasLenis) {
      const lenis = new window.Lenis({
        duration: 1.05,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
      });
      if (hasScrollTrigger) {
        lenis.on("scroll", window.ScrollTrigger.update);
      }
      if (hasGsap) {
        window.gsap.ticker.add((time) => {
          lenis.raf(time * 1000);
        });
        window.gsap.ticker.lagSmoothing(0);
      } else {
        const raf = (time) => {
          lenis.raf(time);
          requestAnimationFrame(raf);
        };
        requestAnimationFrame(raf);
      }
    }

    if (hasGsap) {
      window.gsap.from(".hero-reveal", {
        y: 22,
        opacity: 0,
        duration: 0.72,
        stagger: 0.08,
        ease: "power3.out",
        clearProps: "transform,opacity",
      });
    }

    if (hasGsap && hasScrollTrigger) {
      document.querySelectorAll(".reveal-up").forEach((el) => {
        window.gsap.from(el, {
          y: 24,
          opacity: 0,
          duration: 0.65,
          ease: "power2.out",
          clearProps: "transform,opacity",
          scrollTrigger: {
            trigger: el,
            start: "top 88%",
            once: true,
          },
        });
      });
    }
  }

  if (document.readyState === "complete") {
    initMotion();
  } else {
    window.addEventListener("load", initMotion, { once: true });
  }
})();
