// ─── iChess Custom Coach Runtime & Hybrid Voice Engine ──────────────────────
// Pure Vanilla JS SDK for built-in & drop-in custom coach personas.
// Handles registry, smart line selection (cooldown, priority override, last-10 dedup),
// zero-404 MP3 manifest check, Web Speech fallback, and Shadow DOM speech bubble dispatch.

(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.IchessCustomCoach = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const CUSTOM_PREFIX = "custom:";
  const DEFAULT_COOLDOWN_MS = 2500;
  const MAX_RECENT_LINES = 10;
  const HIGH_PRIORITY_THRESHOLD = 4;

  // Built-in custom coach registry.
  // Adding a future custom coach: drop scripts/coach-assets/custom/<id>/ and add an entry here.
  const REGISTRY = new Map();

  function registerCustomCoach(meta) {
    if (!meta || !meta.id) return null;
    const id = String(meta.id).trim().toLowerCase();
    const entry = {
      id,
      configId: meta.configId || CUSTOM_PREFIX + id,
      name: meta.name || id.charAt(0).toUpperCase() + id.slice(1),
      tag: meta.tag || "Custom",
      folder: meta.folder || `scripts/coach-assets/custom/${id}`,
      avatar: meta.avatar || "avatar.svg",
      manifest: meta.manifest || "coach.json",
    };
    REGISTRY.set(entry.configId, entry);
    return entry;
  }

  // Flagship built-in custom coach
  registerCustomCoach({
    id: "bro",
    configId: "custom:bro",
    name: "Bro",
    tag: "Hype Slang",
    folder: "scripts/coach-assets/custom/bro",
    avatar: "avatar.svg",
    manifest: "coach.json",
  });

  function isCustomCoachId(coachId) {
    return typeof coachId === "string" && coachId.startsWith(CUSTOM_PREFIX) && REGISTRY.has(coachId);
  }

  function getCustomCoach(coachId) {
    if (!coachId) return null;
    if (REGISTRY.has(coachId)) return REGISTRY.get(coachId);
    const prefixed = CUSTOM_PREFIX + String(coachId).toLowerCase();
    return REGISTRY.get(prefixed) || null;
  }

  function getCustomCoaches() {
    return Array.from(REGISTRY.values());
  }

  function getAssetUrl(relativePath) {
    try {
      if (typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.getURL === "function") {
        return chrome.runtime.getURL(relativePath);
      }
    } catch (_) {}
    return relativePath;
  }

  function getCoachAvatarUrl(coachId) {
    const entry = getCustomCoach(coachId);
    if (!entry) return null;
    return getAssetUrl(`${entry.folder}/${entry.avatar}`);
  }

  function interpolateTemplate(template, vars = {}) {
    if (!template || typeof template !== "string") return "";
    return template.replace(/\{(san|piece|square|eval)\}/g, (_, key) => {
      const val = vars[key];
      return val !== undefined && val !== null && val !== "" ? String(val) : "";
    });
  }

  /**
   * Stateful smart line picker with cooldown, priority override, chance gate,
   * and last-10 recent-line deduplication. Exported for unit testing.
   */
  function createLinePicker(options = {}) {
    const cooldownMs =
      typeof options.cooldownMs === "number" ? options.cooldownMs : DEFAULT_COOLDOWN_MS;
    const maxRecent =
      typeof options.maxRecent === "number" ? options.maxRecent : MAX_RECENT_LINES;
    const randomFn = typeof options.random === "function" ? options.random : Math.random;
    const nowFn = typeof options.now === "function" ? options.now : Date.now;

    let recentIds = [];
    let lastSpokenAt = 0;

    function pick(coachData, tagList = [], vars = {}, pickOpts = {}) {
      if (!coachData || !coachData.tags || !Array.isArray(tagList) || tagList.length === 0) {
        return null;
      }
      const tagsMap = coachData.tags;
      let matchedTag = null;
      let tagEntry = null;

      for (const tag of tagList) {
        if (Object.prototype.hasOwnProperty.call(tagsMap, tag)) {
          const candidate = tagsMap[tag];
          if (candidate && Array.isArray(candidate.lines) && candidate.lines.length > 0) {
            matchedTag = tag;
            tagEntry = candidate;
            break;
          }
        }
      }

      if (!matchedTag || !tagEntry) return null;

      const priority = typeof tagEntry.priority === "number" ? tagEntry.priority : 2;
      const chance = typeof tagEntry.chance === "number" ? tagEntry.chance : 1.0;
      const mood = tagEntry.mood || "chill";
      const badge = tagEntry.badge || "";
      const now = nowFn();
      const force = Boolean(pickOpts.force);

      // Cooldown check: priority >= 4 breaks cooldown immediately
      if (!force && priority < HIGH_PRIORITY_THRESHOLD && lastSpokenAt > 0 && now - lastSpokenAt < cooldownMs) {
        return null;
      }

      // Chance roll for routine moves
      if (!force && chance < 1.0 && randomFn() > chance) {
        return null;
      }

      // Filter out lines seen in the last 10 outputs
      const freshLines = tagEntry.lines.filter((line) => !recentIds.includes(line.id));
      const pool = freshLines.length > 0 ? freshLines : tagEntry.lines;
      const idx = Math.min(pool.length - 1, Math.floor(randomFn() * pool.length));
      const chosen = pool[idx];
      if (!chosen) return null;

      recentIds.push(chosen.id);
      if (recentIds.length > maxRecent) {
        recentIds = recentIds.slice(-maxRecent);
      }
      lastSpokenAt = now;

      const displayText = interpolateTemplate(chosen.text, vars);
      const speechText = interpolateTemplate(chosen.tts_text || chosen.text, vars);

      return {
        tag: matchedTag,
        id: chosen.id,
        text: displayText,
        speechText,
        audio: chosen.audio || null,
        priority,
        mood,
        badge,
      };
    }

    function reset() {
      recentIds = [];
      lastSpokenAt = 0;
    }

    return {
      pick,
      reset,
      getRecentIds: () => recentIds.slice(),
      getLastSpokenAt: () => lastSpokenAt,
    };
  }

  // Per-coach loaded data & audio availability cache (prevents repeated 404s)
  const dataCache = new Map(); // configId -> Promise<{ coachData, audioSet }>
  const pickerMap = new Map(); // configId -> picker
  let activeSpeechSeq = 0;
  let lastEvalCp = null;
  let lastMate = null;
  let lastFenBeforeMove = "";
  let recentClassifications = [];
  let moveCounter = 0;
  let hasSpokenGameStart = false;
  let activeFallbackTimer = null;

  function getPicker(configId) {
    if (!pickerMap.has(configId)) {
      pickerMap.set(configId, createLinePicker());
    }
    return pickerMap.get(configId);
  }

  function loadCoachAssets(configId) {
    if (dataCache.has(configId)) return dataCache.get(configId);
    const entry = getCustomCoach(configId);
    if (!entry) return Promise.resolve(null);

    const promise = (async () => {
      try {
        const coachUrl = getAssetUrl(`${entry.folder}/${entry.manifest}`);
        const res = await fetch(coachUrl);
        if (!res.ok) return null;
        const coachData = await res.json();

        // Single optional audio manifest fetch: avoids per-clip 404 console spam on Day 1.
        const audioSet = new Set();
        try {
          const manifestUrl = getAssetUrl(`${entry.folder}/audio/index.json`);
          const mRes = await fetch(manifestUrl);
          if (mRes.ok) {
            const manifestJson = await mRes.json();
            const list = Array.isArray(manifestJson)
              ? manifestJson
              : Array.isArray(manifestJson && manifestJson.files)
                ? manifestJson.files
                : [];
            for (const f of list) {
              if (typeof f === "string" && f.trim()) {
                audioSet.add(f.trim());
              }
            }
          }
        } catch (_) {}

        return { entry, coachData, audioSet };
      } catch (_) {
        return null;
      }
    })();

    dataCache.set(configId, promise);
    return promise;
  }

  // ── Hybrid Voice Engine (MP3 via Offscreen Hub -> speechSynthesis fallback) ─
  function pickBestVoice() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (voices.length === 0) return null;

    const preferredPatterns = [
      /andrew/i,
      /guy/i,
      /matthew/i,
      /brian/i,
      /christopher/i,
      /daniel/i,
      /david/i,
      /alex/i,
      /google us english/i,
      /samantha/i,
    ];

    const enVoices = voices.filter((v) => /^en(-|_)/i.test(v.lang || ""));
    const pool = enVoices.length > 0 ? enVoices : voices;

    for (const pat of preferredPatterns) {
      const hit = pool.find((v) => pat.test(v.name || ""));
      if (hit) return hit;
    }
    return pool.find((v) => v.localService) || pool[0];
  }

  function stopAudio() {
    activeSpeechSeq += 1;
    if (activeFallbackTimer) {
      clearTimeout(activeFallbackTimer);
      activeFallbackTimer = null;
    }
    try {
      if (typeof IchessEngineHub !== "undefined" && typeof IchessEngineHub.stopAudio === "function") {
        IchessEngineHub.stopAudio();
      }
    } catch (_) {}
    try {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    } catch (_) {}
  }

  function speakWithTts(text, mood, voiceCfg, onEnd) {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !text) {
      if (typeof onEnd === "function") onEnd();
      return;
    }
    const seq = ++activeSpeechSeq;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const voice = pickBestVoice();
      if (voice) utter.voice = voice;
      utter.lang = (voice && voice.lang) || "en-US";

      const baseRate = (voiceCfg && voiceCfg.rate) || 1.08;
      const basePitch = (voiceCfg && voiceCfg.pitch) || 1.0;

      if (mood === "hype") {
        utter.rate = (voiceCfg && voiceCfg.hypeRate) || 1.15;
        utter.pitch = (voiceCfg && voiceCfg.hypePitch) || 1.07;
      } else if (mood === "roast") {
        utter.rate = Math.max(1.0, baseRate - 0.02);
        utter.pitch = Math.max(0.9, basePitch - 0.04);
      } else if (mood === "shocked") {
        utter.rate = Math.min(1.25, baseRate + 0.04);
        utter.pitch = Math.min(1.15, basePitch + 0.05);
      } else {
        utter.rate = baseRate;
        utter.pitch = basePitch;
      }

      let finished = false;
      const finish = () => {
        if (finished || seq !== activeSpeechSeq) return;
        finished = true;
        if (activeFallbackTimer) {
          clearTimeout(activeFallbackTimer);
          activeFallbackTimer = null;
        }
        if (typeof onEnd === "function") onEnd();
      };

      utter.onend = finish;
      utter.onerror = finish;

      // Safety fallback in case browser speechSynthesis stalls without firing onend
      const estDurationMs = Math.max(2500, Math.min(12000, text.length * 75));
      activeFallbackTimer = setTimeout(finish, estDurationMs);

      window.speechSynthesis.speak(utter);
    } catch (_) {
      if (typeof onEnd === "function") onEnd();
    }
  }

  async function playLineAudio(bundle, picked, allowSpeech, onEnd) {
    if (!allowSpeech) {
      if (typeof onEnd === "function") onEnd();
      return;
    }

    stopAudio();
    const seq = activeSpeechSeq;
    const { entry, coachData, audioSet } = bundle;
    const hasClip = Boolean(picked.audio && audioSet && audioSet.has(picked.audio));

    if (
      hasClip &&
      typeof IchessEngineHub !== "undefined" &&
      typeof IchessEngineHub.playAudio === "function"
    ) {
      const clipUrl = getAssetUrl(`${entry.folder}/audio/${picked.audio}`);
      try {
        const res = await IchessEngineHub.playAudio(clipUrl);
        if (seq !== activeSpeechSeq) return;
        if (res && res.played !== false) {
          if (typeof onEnd === "function") onEnd();
          return;
        }
      } catch (_) {}
    }

    if (seq !== activeSpeechSeq) return;
    speakWithTts(picked.speechText || picked.text, picked.mood, coachData.voice, onEnd);
  }

  function showBubble(entry, picked, cfg, onAudioFinishedHook) {
    if (cfg && cfg.showSubtitles === false) return;
    if (typeof root.IchessUI !== "undefined" && typeof root.IchessUI.showCoachBubble === "function") {
      root.IchessUI.setTheme((cfg && cfg.menuTheme) || "dark");
      const avatarUrl = getAssetUrl(`${entry.folder}/${entry.avatar}`);
      root.IchessUI.showCoachBubble({
        coachName: entry.name,
        avatarUrl,
        badge: picked.badge,
        mood: picked.mood,
        text: picked.text,
        holdMs: 2500,
        manualEnd: Boolean(onAudioFinishedHook),
      });
    } else if (typeof root.showSubtitle === "function") {
      root.showSubtitle(picked.text);
    }
  }

  function notifyBubbleAudioEnd() {
    if (typeof root.IchessUI !== "undefined" && typeof root.IchessUI.notifyCoachAudioEnd === "function") {
      root.IchessUI.notifyCoachAudioEnd(2500);
    }
  }

  function resetGame() {
    stopAudio();
    lastEvalCp = null;
    lastMate = null;
    lastFenBeforeMove = "";
    recentClassifications = [];
    moveCounter = 0;
    hasSpokenGameStart = false;
    if (typeof root.IchessUI !== "undefined" && typeof root.IchessUI.hideCoachBubble === "function") {
      root.IchessUI.hideCoachBubble();
    }
  }

  function updateEvalSnapshot(evalStr, playerColor = "w") {
    if (!root.IchessMoveDetector || typeof root.IchessMoveDetector.parseEvalString !== "function") {
      return;
    }
    const parsed = root.IchessMoveDetector.parseEvalString(evalStr, playerColor);
    if (parsed.cp !== null || parsed.mate !== null) {
      lastEvalCp = parsed.cp;
      lastMate = parsed.mate;
    }
  }

  function recordFenBefore(fen) {
    if (fen && typeof fen === "string") {
      lastFenBeforeMove = fen;
    }
  }

  async function triggerEvent(configId, eventName, cfg = {}, vars = {}) {
    if (!isCustomCoachId(configId)) return null;
    const bundle = await loadCoachAssets(configId);
    if (!bundle) return null;
    const picker = getPicker(configId);
    const picked = picker.pick(bundle.coachData, [eventName], vars, { force: true });
    if (!picked) return null;

    const allowSpeech = Boolean(cfg.speach);
    showBubble(bundle.entry, picked, cfg, allowSpeech);
    await playLineAudio(bundle, picked, allowSpeech, () => notifyBubbleAudioEnd());
    return picked;
  }

  /**
   * Main runtime entry point for every classified move when a custom coach is active.
   */
  async function handleMove(context = {}, cfg = {}) {
    const configId = cfg.coach;
    if (!isCustomCoachId(configId)) return null;
    const bundle = await loadCoachAssets(configId);
    if (!bundle) return null;

    const detector = root.IchessMoveDetector;
    if (!detector || typeof detector.detectTags !== "function") return null;

    const fenAfter = context.fenAfter || "";
    const fenBefore = context.fenBefore || lastFenBeforeMove || "";
    const playerColor = context.playerColor || "white";
    const normClass = detector.normalizeClassification(context.classification);

    let moveObj = context.moveObj || null;
    if (!moveObj && context.moveLan && context.moveLan.length >= 4) {
      moveObj = {
        from: context.moveLan.slice(0, 2),
        to: context.moveLan.slice(2, 4),
        promotion: context.moveLan.length >= 5 ? context.moveLan[4] : undefined,
      };
    }

    // Derive fenBefore cleanly from moveLan if caller didn't have it cached
    let resolvedMove = moveObj;
    if (typeof Chess === "function" && fenBefore && moveObj && moveObj.from && moveObj.to) {
      try {
        const tmp = new Chess(fenBefore);
        const applied = tmp.move({
          from: moveObj.from,
          to: moveObj.to,
          promotion: moveObj.promotion,
        });
        if (applied) resolvedMove = applied;
      } catch (_) {}
    }

    const evalBeforeCp =
      typeof context.evalBeforeCp === "number" ? context.evalBeforeCp : lastEvalCp;
    const evalAfterCp =
      typeof context.evalAfterCp === "number" ? context.evalAfterCp : lastEvalCp;
    const mateBefore =
      typeof context.mateBefore === "number" ? context.mateBefore : lastMate;
    const mateAfter =
      typeof context.mateAfter === "number" ? context.mateAfter : lastMate;

    moveCounter += 1;
    const tags = detector.detectTags({
      fenBefore,
      fenAfter,
      moveObj: resolvedMove,
      classification: normClass || context.classification,
      evalBeforeCp,
      evalAfterCp,
      mateBefore,
      mateAfter,
      playerColor,
      moveNumber: context.moveNumber || Math.ceil(moveCounter / 2),
      recentClassifications: recentClassifications.slice(),
    });

    if (normClass) {
      recentClassifications.push(normClass);
      if (recentClassifications.length > 10) {
        recentClassifications = recentClassifications.slice(-10);
      }
    }

    // Update remembered board/eval state for next ply
    if (fenAfter) lastFenBeforeMove = fenAfter;
    if (typeof context.evalAfterCp === "number") lastEvalCp = context.evalAfterCp;
    if (typeof context.mateAfter === "number") lastMate = context.mateAfter;

    const vars = detector.extractTemplateVars(
      { moveObj: resolvedMove, evalAfterCp, mateAfter },
      resolvedMove,
    );

    const picker = getPicker(configId);
    const picked = picker.pick(bundle.coachData, tags, vars, {
      force: Boolean(context.force),
    });
    if (!picked) return null;

    const allowSpeech = Boolean(cfg.speach);
    showBubble(bundle.entry, picked, cfg, allowSpeech);
    await playLineAudio(bundle, picked, allowSpeech, () => notifyBubbleAudioEnd());
    return { ...picked, tags, vars };
  }

  function maybeSpeakGameStart(cfg = {}) {
    if (!isCustomCoachId(cfg.coach) || hasSpokenGameStart) return;
    hasSpokenGameStart = true;
    triggerEvent(cfg.coach, "game_start", cfg);
  }

  function preloadCoach(configId) {
    if (!isCustomCoachId(configId)) return Promise.resolve(null);
    return loadCoachAssets(configId);
  }

  return {
    CUSTOM_PREFIX,
    DEFAULT_COOLDOWN_MS,
    MAX_RECENT_LINES,
    registerCustomCoach,
    isCustomCoachId,
    getCustomCoach,
    getCustomCoaches,
    getCoachAvatarUrl,
    interpolateTemplate,
    createLinePicker,
    preloadCoach,
    handleMove,
    triggerEvent,
    maybeSpeakGameStart,
    updateEvalSnapshot,
    recordFenBefore,
    stopAudio,
    resetGame,
  };
});
