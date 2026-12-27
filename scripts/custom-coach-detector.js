// ─── iChess Custom Coach – Tactical Move-Tag Detector ───────────────────────
// Pure Vanilla JS tactical analyzer built on engine/chess_min.js (`Chess`).
// Zero external dependencies. Works in browser content scripts, PGN page, and Node tests.
// Exposes globalThis.IchessMoveDetector (and module.exports in CommonJS).

(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.IchessMoveDetector = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const PIECE_VALUES = {
    p: 1,
    n: 3,
    b: 3,
    r: 5,
    q: 9,
    k: 100,
  };

  const PIECE_NAMES = {
    p: "pawn",
    n: "knight",
    b: "bishop",
    r: "rook",
    q: "queen",
    k: "king",
  };

  const FILES = "abcdefgh";

  const CLASSIFICATION_ALIASES = {
    greatfind: "great",
    great_find: "great",
    greatmove: "great",
    bestmove: "best",
    best_move: "best",
    blundermove: "blunder",
    missedwin: "miss",
    missed_win: "miss",
    missedmate: "miss",
    checkmate: "tactic_checkmate",
    bookmove: "book",
    forcedmove: "forced",
  };

  const VALID_CLASSIFICATIONS = new Set([
    "brilliant",
    "great",
    "best",
    "excellent",
    "good",
    "book",
    "forced",
    "inaccuracy",
    "mistake",
    "miss",
    "blunder",
  ]);

  const STREAK_BEST_SET = new Set(["best", "great", "brilliant"]);
  const STREAK_BLUNDER_SET = new Set(["mistake", "blunder"]);

  function resolveChessCtor(overrideCtor) {
    if (typeof overrideCtor === "function") return overrideCtor;
    if (typeof Chess === "function") return Chess;
    if (root && typeof root.Chess === "function") return root.Chess;
    return null;
  }

  function normalizeColor(color) {
    if (!color) return null;
    const c = String(color).trim().toLowerCase();
    if (c === "w" || c === "white") return "w";
    if (c === "b" || c === "black") return "b";
    return null;
  }

  function oppositeColor(color) {
    return color === "w" ? "b" : "w";
  }

  function normalizeClassification(raw) {
    if (!raw) return "";
    const key = String(raw).trim().toLowerCase().replace(/\s+/g, "_");
    if (CLASSIFICATION_ALIASES[key]) {
      const mapped = CLASSIFICATION_ALIASES[key];
      return VALID_CLASSIFICATIONS.has(mapped) ? mapped : "";
    }
    return VALID_CLASSIFICATIONS.has(key) ? key : "";
  }

  /**
   * Parse an engine eval string (White-relative, e.g. "+1.24", "-0.80", "#3", "#-1", "M2")
   * into { cp, mate } relative to `playerColor` ("w"/"white" or "b"/"black").
   */
  function parseEvalString(evalStr, playerColor = "w") {
    if (evalStr === null || evalStr === undefined) {
      return { cp: null, mate: null };
    }
    const raw = String(evalStr).trim();
    if (!raw || /^book$/i.test(raw)) {
      return { cp: null, mate: null };
    }
    const color = normalizeColor(playerColor) || "w";
    const flip = color === "b" ? -1 : 1;

    const mateMatch = raw.match(/^(?:#|m)([+-]?\d+)$/i);
    if (mateMatch) {
      const num = parseInt(mateMatch[1], 10);
      if (Number.isFinite(num)) {
        const mateVal = num * flip;
        return { cp: mateVal > 0 ? 10000 : mateVal < 0 ? -10000 : 0, mate: mateVal };
      }
    }

    const num = parseFloat(raw.replace(/^\+/, ""));
    if (Number.isFinite(num)) {
      return { cp: Math.round(num * 100) * flip, mate: null };
    }
    return { cp: null, mate: null };
  }

  function formatEvalForDisplay(evalCp, mate) {
    if (mate !== null && mate !== undefined && mate !== 0) {
      return mate > 0 ? `M${mate}` : `-M${Math.abs(mate)}`;
    }
    if (evalCp === null || evalCp === undefined || !Number.isFinite(evalCp)) {
      return "0.0";
    }
    const pawns = evalCp / 100;
    const sign = pawns > 0 ? "+" : "";
    return `${sign}${pawns.toFixed(1)}`;
  }

  function squareToCoords(sq) {
    if (!sq || sq.length < 2) return null;
    const file = FILES.indexOf(sq[0].toLowerCase());
    const rank = parseInt(sq[1], 10) - 1;
    if (file < 0 || file > 7 || rank < 0 || rank > 7 || Number.isNaN(rank)) return null;
    return { file, rank };
  }

  function coordsToSquare(file, rank) {
    if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
    return FILES[file] + String(rank + 1);
  }

  function buildBoardMap(chess) {
    const map = new Map();
    const grid = chess.board();
    for (let r = 0; r < 8; r += 1) {
      const rank = 8 - r;
      for (let f = 0; f < 8; f += 1) {
        const piece = grid[r][f];
        if (piece) {
          map.set(FILES[f] + String(rank), {
            type: piece.type,
            color: piece.color,
            square: FILES[f] + String(rank),
          });
        }
      }
    }
    return map;
  }

  const KNIGHT_OFFSETS = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];

  /**
   * Returns all squares attacked by the piece at `fromSq` given occupancy `boardMap`.
   */
  function getAttackedSquaresFrom(boardMap, fromSq, piece) {
    const origin = squareToCoords(fromSq);
    if (!origin || !piece) return [];
    const results = [];

    if (piece.type === "p") {
      const dir = piece.color === "w" ? 1 : -1;
      for (const df of [-1, 1]) {
        const sq = coordsToSquare(origin.file + df, origin.rank + dir);
        if (sq) results.push(sq);
      }
      return results;
    }

    if (piece.type === "n") {
      for (const [df, dr] of KNIGHT_OFFSETS) {
        const sq = coordsToSquare(origin.file + df, origin.rank + dr);
        if (sq) results.push(sq);
      }
      return results;
    }

    if (piece.type === "k") {
      for (let df = -1; df <= 1; df += 1) {
        for (let dr = -1; dr <= 1; dr += 1) {
          if (df === 0 && dr === 0) continue;
          const sq = coordsToSquare(origin.file + df, origin.rank + dr);
          if (sq) results.push(sq);
        }
      }
      return results;
    }

    const dirs =
      piece.type === "b" ? BISHOP_DIRS : piece.type === "r" ? ROOK_DIRS : QUEEN_DIRS;

    for (const [df, dr] of dirs) {
      let f = origin.file + df;
      let r = origin.rank + dr;
      while (f >= 0 && f < 8 && r >= 0 && r < 8) {
        const sq = FILES[f] + String(r + 1);
        results.push(sq);
        if (boardMap.has(sq)) break;
        f += df;
        r += dr;
      }
    }
    return results;
  }

  /**
   * Returns all pieces of `attackerColor` that attack `targetSq` on `boardMap`.
   */
  function getAttackers(boardMap, targetSq, attackerColor) {
    const attackers = [];
    for (const piece of boardMap.values()) {
      if (piece.color !== attackerColor) continue;
      if (piece.square === targetSq) continue;
      const attacked = getAttackedSquaresFrom(boardMap, piece.square, piece);
      if (attacked.includes(targetSq)) {
        attackers.push(piece);
      }
    }
    return attackers;
  }

  function isSquareDefendedBy(boardMap, targetSq, defenderColor) {
    return getAttackers(boardMap, targetSq, defenderColor).length > 0;
  }

  function lowestPieceValue(pieces) {
    let min = Infinity;
    for (const p of pieces) {
      const v = PIECE_VALUES[p.type] ?? 0;
      if (v < min) min = v;
    }
    return min;
  }

  function isPieceHanging(boardMap, piece, attackerColor, defenderColor) {
    if (!piece || piece.type === "k") return false;
    const attackers = getAttackers(boardMap, piece.square, attackerColor);
    if (attackers.length === 0) return false;
    const pieceValue = PIECE_VALUES[piece.type] ?? 0;
    const minAttacker = lowestPieceValue(attackers);
    if (minAttacker < pieceValue) return true;
    const defended = isSquareDefendedBy(boardMap, piece.square, defenderColor);
    return !defended;
  }

  function hasLegalCheckmate(chess) {
    const legalMoves = chess.moves({ verbose: true });
    for (const mv of legalMoves) {
      chess.move(mv);
      const mated = chess.in_checkmate();
      chess.undo();
      if (mated) return true;
    }
    return false;
  }

  function resolveMoveObj(chessBefore, moveObj, fenAfter) {
    if (moveObj && typeof moveObj === "object" && moveObj.from && moveObj.to) {
      if (!moveObj.san || !moveObj.flags || !moveObj.piece) {
        try {
          const played = chessBefore.move({
            from: moveObj.from,
            to: moveObj.to,
            promotion: moveObj.promotion,
          });
          if (played) {
            chessBefore.undo();
            return { ...played, ...moveObj, san: played.san, flags: played.flags, piece: played.piece };
          }
        } catch (_) {}
      }
      return { ...moveObj };
    }
    if (typeof moveObj === "string" && chessBefore) {
      try {
        const played = chessBefore.move(moveObj, { sloppy: true });
        if (played) {
          chessBefore.undo();
          return played;
        }
      } catch (_) {}
    }
    if (chessBefore && fenAfter) {
      const targetBoard = fenAfter.split(" ")[0];
      const candidates = chessBefore.moves({ verbose: true });
      for (const mv of candidates) {
        chessBefore.move(mv);
        const matches = chessBefore.fen().split(" ")[0] === targetBoard;
        chessBefore.undo();
        if (matches) return mv;
      }
    }
    return null;
  }

  function detectFork(boardMapAfter, movedPiece, moverColor) {
    if (!movedPiece) return false;
    const enemyColor = oppositeColor(moverColor);
    const moverValue = PIECE_VALUES[movedPiece.type] ?? 0;
    const attackedSquares = getAttackedSquaresFrom(
      boardMapAfter,
      movedPiece.square,
      movedPiece,
    );

    const targets = [];
    for (const sq of attackedSquares) {
      const occupant = boardMapAfter.get(sq);
      if (!occupant || occupant.color !== enemyColor) continue;

      const targetValue = PIECE_VALUES[occupant.type] ?? 0;
      const isKing = occupant.type === "k";
      const higherValue = targetValue > moverValue;
      const undefendedPiece =
        occupant.type !== "p" && !isSquareDefendedBy(boardMapAfter, sq, enemyColor);

      if (isKing || higherValue || undefendedPiece) {
        targets.push(occupant);
      }
    }

    return targets.length >= 2;
  }

  function isEvalEqualOrWinning(evalAfterCp, mateAfter) {
    if (mateAfter !== null && mateAfter !== undefined) {
      return mateAfter > 0;
    }
    if (evalAfterCp === null || evalAfterCp === undefined) {
      return true;
    }
    return evalAfterCp >= -50;
  }

  function detectSacrifice(boardMapAfter, movedPiece, moverColor, normClass, evalAfterCp, mateAfter) {
    if (!movedPiece) return null;
    if (normClass !== "brilliant" && normClass !== "great") return null;
    if (movedPiece.type !== "r" && movedPiece.type !== "q" && movedPiece.type !== "n" && movedPiece.type !== "b") {
      return null;
    }
    if (!isEvalEqualOrWinning(evalAfterCp, mateAfter)) return null;

    const enemyColor = oppositeColor(moverColor);
    const attackers = getAttackers(boardMapAfter, movedPiece.square, enemyColor);
    if (attackers.length === 0) return null;

    const moverValue = PIECE_VALUES[movedPiece.type] ?? 0;
    const minAttackerValue = lowestPieceValue(attackers);
    const defended = isSquareDefendedBy(boardMapAfter, movedPiece.square, moverColor);

    if (minAttackerValue < moverValue || !defended) {
      if (movedPiece.type === "r") return "brilliant_rook_sacrifice";
      if (movedPiece.type === "q") return "brilliant_queen_sacrifice";
      return "brilliant_piece_sacrifice";
    }
    return null;
  }

  function findHangingOwnPiece(boardMapAfter, moverColor, targetType, movedToSq) {
    const enemyColor = oppositeColor(moverColor);
    let movedMatched = false;
    let anyMatched = false;

    for (const piece of boardMapAfter.values()) {
      if (piece.color !== moverColor || piece.type !== targetType) continue;
      if (isPieceHanging(boardMapAfter, piece, enemyColor, moverColor)) {
        anyMatched = true;
        if (piece.square === movedToSq) {
          movedMatched = true;
        }
      }
    }
    return { anyMatched, movedMatched };
  }

  /**
   * Detect prioritized tactical & flow tags for a single move.
   * Returns an array of tag strings (most specific first, generic classification last).
   */
  function detectTags(input = {}) {
    const tags = [];
    const pushUnique = (tag) => {
      if (tag && !tags.includes(tag)) tags.push(tag);
    };

    // Direct game lifecycle events (can be emitted with or without board state)
    if (input.event === "game_start") {
      pushUnique("game_start");
      return tags;
    }
    if (input.event === "game_win") {
      pushUnique("game_win");
      return tags;
    }
    if (input.event === "game_loss") {
      pushUnique("game_loss");
      return tags;
    }

    const ChessCtor = resolveChessCtor(input.Chess);
    const normClass = normalizeClassification(input.classification);
    const evalBeforeCp =
      typeof input.evalBeforeCp === "number" && Number.isFinite(input.evalBeforeCp)
        ? input.evalBeforeCp
        : null;
    const evalAfterCp =
      typeof input.evalAfterCp === "number" && Number.isFinite(input.evalAfterCp)
        ? input.evalAfterCp
        : null;
    const mateBefore =
      typeof input.mateBefore === "number" && Number.isFinite(input.mateBefore)
        ? input.mateBefore
        : null;
    const mateAfter =
      typeof input.mateAfter === "number" && Number.isFinite(input.mateAfter)
        ? input.mateAfter
        : null;

    let chessBefore = null;
    let chessAfter = null;
    let moveObj = null;

    if (ChessCtor && input.fenBefore) {
      try {
        const candidate = new ChessCtor(input.fenBefore);
        if (candidate && typeof candidate.board === "function") chessBefore = candidate;
      } catch (_) {}
    }

    moveObj = resolveMoveObj(chessBefore, input.moveObj, input.fenAfter);

    if (ChessCtor && input.fenAfter) {
      try {
        const candidate = new ChessCtor(input.fenAfter);
        if (candidate && typeof candidate.board === "function") chessAfter = candidate;
      } catch (_) {}
    } else if (chessBefore && moveObj) {
      try {
        const clone = new ChessCtor(input.fenBefore);
        const applied = clone.move(
          moveObj.from && moveObj.to
            ? { from: moveObj.from, to: moveObj.to, promotion: moveObj.promotion }
            : moveObj.san,
          { sloppy: true },
        );
        if (applied) chessAfter = clone;
      } catch (_) {}
    }

    const moverColor =
      normalizeColor(moveObj && moveObj.color) ||
      (chessBefore ? chessBefore.turn() : null) ||
      normalizeColor(input.playerColor) ||
      "w";

    const boardMapAfter = chessAfter ? buildBoardMap(chessAfter) : null;
    const movedPieceAfter =
      boardMapAfter && moveObj && moveObj.to ? boardMapAfter.get(moveObj.to) || null : null;

    // ── 1. Highest-priority: Checkmate ───────────────────────────────────────
    const isCheckmate = Boolean(
      (chessAfter && chessAfter.in_checkmate()) ||
        (moveObj && typeof moveObj.san === "string" && moveObj.san.endsWith("#")),
    );
    if (isCheckmate) {
      pushUnique("tactic_checkmate");
    }

    // ── 2. Mate-in-1 allowed / Missed forced mate / Throw winning game ──────
    const allowsMateIn1 = Boolean(
      !isCheckmate &&
        ((mateAfter !== null && mateAfter === -1) ||
          (chessAfter && hasLegalCheckmate(chessAfter))),
    );
    if (allowsMateIn1 && (mateBefore === null || mateBefore !== -1)) {
      pushUnique("blunder_mate_in_1");
    }

    const missedForcedMate = Boolean(
      !isCheckmate &&
        mateBefore !== null &&
        mateBefore > 0 &&
        (mateAfter === null || mateAfter <= 0),
    );
    if (missedForcedMate) {
      pushUnique("blunder_missed_mate");
    }

    const threwWinningGame = Boolean(
      !isCheckmate &&
        evalBeforeCp !== null &&
        evalAfterCp !== null &&
        evalBeforeCp >= 400 &&
        evalAfterCp <= 0,
    );
    if (threwWinningGame) {
      pushUnique("throw_winning_game");
    }

    // ── 3. Signature sacrifices (Rook, Queen, Minor Piece) ───────────────────
    if (boardMapAfter && movedPieceAfter && !isCheckmate) {
      const sacTag = detectSacrifice(
        boardMapAfter,
        movedPieceAfter,
        moverColor,
        normClass,
        evalAfterCp,
        mateAfter,
      );
      if (sacTag) {
        pushUnique(sacTag);
      }
    }

    // ── 4. Brutal hangs (Queen, Rook) ────────────────────────────────────────
    if (boardMapAfter && !isCheckmate) {
      const isBadMove =
        normClass === "blunder" ||
        normClass === "mistake" ||
        normClass === "miss" ||
        normClass === "inaccuracy" ||
        (evalBeforeCp !== null && evalAfterCp !== null && evalBeforeCp - evalAfterCp >= 180) ||
        !normClass;

      const queenHang = findHangingOwnPiece(
        boardMapAfter,
        moverColor,
        "q",
        moveObj && moveObj.to,
      );
      if (queenHang.anyMatched && (isBadMove || queenHang.movedMatched) && normClass !== "brilliant" && normClass !== "great") {
        // Avoid calling a sound sacrifice a hang when eval is winning/equal and no drop happened
        const evalOk =
          evalBeforeCp !== null && evalAfterCp !== null
            ? evalBeforeCp - evalAfterCp < 120 && evalAfterCp >= 0
            : false;
        if (!evalOk || normClass === "blunder") {
          pushUnique("blunder_hangs_queen");
        }
      }

      const rookHang = findHangingOwnPiece(
        boardMapAfter,
        moverColor,
        "r",
        moveObj && moveObj.to,
      );
      if (rookHang.anyMatched && (isBadMove || rookHang.movedMatched) && normClass !== "brilliant" && normClass !== "great") {
        const evalOk =
          evalBeforeCp !== null && evalAfterCp !== null
            ? evalBeforeCp - evalAfterCp < 120 && evalAfterCp >= 0
            : false;
        if (!evalOk || normClass === "blunder") {
          pushUnique("blunder_hangs_rook");
        }
      }
    }

    // ── 5. Comeback swing ────────────────────────────────────────────────────
    const comebackSwing = Boolean(
      evalBeforeCp !== null &&
        evalAfterCp !== null &&
        evalBeforeCp <= -300 &&
        evalAfterCp >= 100,
    );
    if (comebackSwing) {
      pushUnique("comeback_swing");
    }

    // ── 6. Tactics & special moves ───────────────────────────────────────────
    const flags = moveObj && typeof moveObj.flags === "string" ? moveObj.flags : "";
    const san = moveObj && typeof moveObj.san === "string" ? moveObj.san : "";

    if (flags.includes("e") || Boolean(moveObj && moveObj.enPassant)) {
      pushUnique("tactic_en_passant");
    }

    const promoPiece = moveObj && moveObj.promotion ? String(moveObj.promotion).toLowerCase() : "";
    if (promoPiece || flags.includes("p")) {
      if (promoPiece && promoPiece !== "q") {
        pushUnique("tactic_underpromotion");
      }
      pushUnique("tactic_promotion");
    }

    if (
      boardMapAfter &&
      movedPieceAfter &&
      !isCheckmate &&
      (evalAfterCp === null || evalAfterCp >= -150) &&
      detectFork(boardMapAfter, movedPieceAfter, moverColor)
    ) {
      pushUnique("tactic_fork");
    }

    if (
      flags.includes("k") ||
      flags.includes("q") ||
      /^O-O(-O)?[+#]?$/.test(san)
    ) {
      pushUnique("tactic_castle");
    }

    // ── 7. Streaks & flow ────────────────────────────────────────────────────
    const recent = Array.isArray(input.recentClassifications)
      ? input.recentClassifications.map(normalizeClassification).filter(Boolean)
      : [];
    const streakSeq = normClass ? [...recent, normClass] : recent;

    if (streakSeq.length >= 3) {
      const last3 = streakSeq.slice(-3);
      if (last3.every((c) => STREAK_BEST_SET.has(c))) {
        pushUnique("streak_best_3");
      }
    }

    if (streakSeq.length >= 2) {
      const last2 = streakSeq.slice(-2);
      if (last2.every((c) => STREAK_BLUNDER_SET.has(c))) {
        pushUnique("streak_blunder_2");
      }
    }

    if (input.moveNumber === 1 && moverColor === "w" && tags.length === 0) {
      pushUnique("game_start");
    }

    // ── 8. Generic classification fallback ───────────────────────────────────
    if (normClass) {
      pushUnique(normClass);
    }

    return tags;
  }

  function extractTemplateVars(input = {}, moveObjResolved = null) {
    const mv = moveObjResolved || input.moveObj || {};
    const san = typeof mv === "string" ? mv : mv.san || mv.from && mv.to ? mv.from + mv.to : "that move";
    const pieceCode = typeof mv === "object" && mv.piece ? String(mv.piece).toLowerCase() : "";
    const square = typeof mv === "object" && mv.to ? mv.to : "";
    return {
      san,
      piece: PIECE_NAMES[pieceCode] || "piece",
      square: square || "there",
      eval: formatEvalForDisplay(input.evalAfterCp, input.mateAfter),
    };
  }

  return {
    PIECE_VALUES,
    PIECE_NAMES,
    detectTags,
    parseEvalString,
    formatEvalForDisplay,
    normalizeClassification,
    extractTemplateVars,
    // Helpers exported for thorough unit testing
    _internal: {
      buildBoardMap,
      getAttackedSquaresFrom,
      getAttackers,
      isPieceHanging,
      detectFork,
      hasLegalCheckmate,
    },
  };
});
