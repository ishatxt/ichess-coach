// ─── iChess Coach v4 – Service Worker (Manifest V3) ─────────────────────────
// Responsibilities:
//   1. Persistent Offscreen Engine Hub lifecycle & long-lived port routing
//   2. Launching Stream Overlay & standalone PGN Analysis tabs
//   3. Toolbar icon click -> toggle coach menu
//   4. 6-hour GitHub manifest.json update notifier
// (Zero chrome.debugger usage; zero base64 audio proxying.)

// ─── Persistent Offscreen Engine Hub & Port Router ──────────────────────────
const OFFSCREEN_PATH = "offscreen/offscreen.html";
const OFFSCREEN_PORT_NAME = "ichess-offscreen";
const CLIENT_PORT_NAME = "ichess-client";
const MAX_PENDING_MESSAGES = 64;

let creatingOffscreenPromise = null;
let offscreenPort = null;
let nextClientSeq = 1;
const clientPorts = new Map(); // clientId -> chrome.runtime.Port
const pendingToOffscreen = []; // queued while offscreen connects/reconnects

async function hasOffscreenDocument() {
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
  if (typeof chrome.runtime.getContexts === "function") {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [offscreenUrl],
    });
    return contexts.length > 0;
  }
  if (typeof clients !== "undefined" && typeof clients.matchAll === "function") {
    const matched = await clients.matchAll();
    return matched.some((c) => c.url === offscreenUrl);
  }
  return false;
}

async function ensureOffscreenDocument() {
  if (!chrome.offscreen || typeof chrome.offscreen.createDocument !== "function") {
    throw new Error("chrome.offscreen API unavailable");
  }
  if (await hasOffscreenDocument()) {
    return true;
  }
  if (creatingOffscreenPromise) {
    return creatingOffscreenPromise;
  }
  creatingOffscreenPromise = chrome.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: ["WORKERS", "AUDIO_PLAYBACK"],
      justification:
        "Host shared Komodo and Torch WASM chess engine workers across tabs and play coach audio.",
    })
    .then(() => true)
    .catch(async (err) => {
      // Handle race where another wake created it concurrently.
      if (await hasOffscreenDocument()) return true;
      throw err;
    })
    .finally(() => {
      creatingOffscreenPromise = null;
    });
  return creatingOffscreenPromise;
}

function flushPendingToOffscreen() {
  if (!offscreenPort) return;
  while (pendingToOffscreen.length > 0) {
    const msg = pendingToOffscreen.shift();
    try {
      offscreenPort.postMessage(msg);
    } catch (err) {
      pendingToOffscreen.unshift(msg);
      offscreenPort = null;
      requestOffscreenReconnect();
      return;
    }
  }
}

function requestOffscreenReconnect() {
  ensureOffscreenDocument()
    .then(() => {
      try {
        chrome.runtime.sendMessage(
          { target: "offscreen", type: "OFFSCREEN_RECONNECT" },
          () => {
            // Suppress unchecked runtime.lastError if offscreen is still booting.
            void chrome.runtime.lastError;
          },
        );
      } catch (_) {}
    })
    .catch((err) => {
      console.warn("[iChess Hub] Offscreen ensure failed:", err && err.message);
      // Fail queued requests so callers do not hang indefinitely.
      while (pendingToOffscreen.length > 0) {
        const msg = pendingToOffscreen.shift();
        const client = clientPorts.get(msg.clientId);
        if (client && msg.reqId !== undefined) {
          try {
            client.postMessage({
              type: "ENGINE_RESPONSE",
              reqId: msg.reqId,
              ok: false,
              error: (err && err.message) || "Offscreen engine hub unavailable",
            });
          } catch (_) {}
        }
      }
    });
}

function forwardToOffscreen(msg) {
  if (offscreenPort) {
    try {
      offscreenPort.postMessage(msg);
      return;
    } catch (_) {
      offscreenPort = null;
    }
  }
  if (pendingToOffscreen.length >= MAX_PENDING_MESSAGES) {
    const dropped = pendingToOffscreen.shift();
    const droppedClient = clientPorts.get(dropped.clientId);
    if (droppedClient && dropped.reqId !== undefined) {
      try {
        droppedClient.postMessage({
          type: "ENGINE_RESPONSE",
          reqId: dropped.reqId,
          ok: false,
          error: "Engine hub queue overflow",
        });
      } catch (_) {}
    }
  }
  pendingToOffscreen.push(msg);
  requestOffscreenReconnect();
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === OFFSCREEN_PORT_NAME) {
    offscreenPort = port;
    port.onMessage.addListener((message) => {
      if (!message || typeof message !== "object") return;
      if (message.type === "OFFSCREEN_READY" || message.type === "PONG") {
        flushPendingToOffscreen();
        return;
      }
      if (message.type === "DAEMON_STATUS_PUSH") {
        for (const [id, client] of clientPorts.entries()) {
          try {
            client.postMessage(message);
          } catch (_) {
            clientPorts.delete(id);
          }
        }
        return;
      }
      if (message.type === "ENGINE_RESPONSE" && message.clientId) {
        const client = clientPorts.get(message.clientId);
        if (!client) return;
        try {
          client.postMessage({
            type: "ENGINE_RESPONSE",
            reqId: message.reqId,
            ok: message.ok,
            data: message.data,
            error: message.error,
          });
        } catch (_) {
          clientPorts.delete(message.clientId);
        }
      }
    });
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (offscreenPort === port) {
        offscreenPort = null;
      }
    });
    flushPendingToOffscreen();
    return;
  }

  if (port.name === CLIENT_PORT_NAME) {
    const tabId = port.sender && port.sender.tab ? port.sender.tab.id : null;
    const clientId = `tab-${tabId ?? "ext"}-${nextClientSeq++}`;
    clientPorts.set(clientId, port);

    port.onMessage.addListener((message) => {
      if (!message || typeof message !== "object") return;
      if (message.type === "PING") {
        try {
          port.postMessage({ type: "PONG", offscreenConnected: Boolean(offscreenPort) });
        } catch (_) {}
        return;
      }
      forwardToOffscreen({
        ...message,
        clientId,
        tabId,
      });
    });

    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      clientPorts.delete(clientId);
      if (offscreenPort) {
        try {
          offscreenPort.postMessage({
            type: "CLIENT_DISCONNECTED",
            clientId,
            tabId,
          });
        } catch (_) {}
      }
    });

    // Do NOT force-create WASM workers here; only ensure the lightweight offscreen
    // host is ready when an actual engine command arrives or explicitly requested.
    try {
      port.postMessage({
        type: "PORT_READY",
        clientId,
        offscreenConnected: Boolean(offscreenPort),
      });
    } catch (_) {}
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (!message || typeof message !== "object") return;
  if (message.type === "stream") {
    chrome.windows.create({
      url: chrome.runtime.getURL("overlay/index.html"),
      type: "popup",
      state: "maximized",
    });
    return;
  }
  if (message.type === "OPEN_PGN_ANALYSIS") {
    chrome.tabs.create({ url: chrome.runtime.getURL("pgn/index.html") });
  }
});

chrome.action.onClicked.addListener((tab) => {
  const url = tab.url || "";
  const allowedDomains = ["chess.com", "lichess.org", "worldchess.com"];
  const isAllowed = allowedDomains.some(d => url.includes(d));
  if (!isAllowed) return;
  chrome.tabs.sendMessage(tab.id, { type: "OPEN_COACH_MENU" });
});

// ─── Update checker ─────────────────────────────────────────────────────────
// Fetches only version metadata from the official repository over HTTPS.
// Remote code is never downloaded or executed, and no user data is sent.
const UPDATE_URL = "https://raw.githubusercontent.com/ishatxt/ichess-coach/main/manifest.json";
const UPDATE_RELEASES_URL = "https://github.com/ishatxt/ichess-coach/releases/latest";
const UPDATE_ALARM = "checkUpdates";
const UPDATE_PERIOD_MINUTES = 360; // six hours
const UPDATE_FETCH_TIMEOUT_MS = 10000;
const UPDATE_NOTIFICATION_ID = "ichess-update";
const UPDATE_LOG_PREFIX = "[iChess Updater]";

function updateLog(...args) {
  console.log(UPDATE_LOG_PREFIX, ...args);
}

function updateWarn(...args) {
  console.warn(UPDATE_LOG_PREFIX, ...args);
}

// Accepts 1 to 4 numeric segments (Chrome manifest rules), rejects anything
// else so a malformed remote value is never used as a version.
function parseVersion(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d+(\.\d+){0,3}$/.test(trimmed)) return null;
  const parts = trimmed.split(".").map(Number);
  if (parts.some((part) => part > 65535)) return null;
  return parts;
}

// Numeric comparison, so 1.10.0 counts as newer than 1.9.0.
// Returns 1 / 0 / -1, or null when either version is missing or malformed.
function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  const length = Math.max(pa.length, pb.length);
  for (let i = 0; i < length; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff > 0) return 1;
    if (diff < 0) return -1;
  }
  return 0;
}

function setUpdateBadge(remoteVersion) {
  const localVersion = chrome.runtime.getManifest().version;
  chrome.action.setBadgeText({ text: "NEW" });
  chrome.action.setBadgeBackgroundColor({ color: "#22c55e" });
  chrome.action.setTitle({
    title: `${chrome.runtime.getManifest().name}: update ${remoteVersion} available (installed ${localVersion})`,
  });
}

function clearUpdateBadge() {
  chrome.action.setBadgeText({ text: "" });
  chrome.action.setTitle({ title: chrome.runtime.getManifest().name });
}

function notifyUpdateAvailable(localVersion, remoteVersion) {
  if (!chrome.notifications || !chrome.notifications.create) {
    updateWarn("notifications API unavailable, keeping the badge only");
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (created) => {
      if (settled) return;
      settled = true;
      resolve(created);
    };
    try {
      chrome.notifications.create(
        UPDATE_NOTIFICATION_ID,
        {
          type: "basic",
          iconUrl: chrome.runtime.getURL("icons/3.png"),
          title: "iChess update available",
          message:
            `Version ${remoteVersion} is available (you have ${localVersion}). ` +
            "Update your source, then reload iChess from chrome://extensions.",
          buttons: [{ title: "View release" }],
          priority: 1,
        },
        () => {
          if (chrome.runtime.lastError) {
            updateWarn("notification failed:", chrome.runtime.lastError.message);
            finish(false);
          } else {
            finish(true);
          }
        },
      );
    } catch (e) {
      updateWarn("notification failed:", e && e.message);
      finish(false);
    }
  });
}

function openUpdateReleasePage() {
  try {
    chrome.tabs.create({ url: UPDATE_RELEASES_URL }, () => {
      if (chrome.runtime.lastError) {
        updateWarn("could not open release page:", chrome.runtime.lastError.message);
      }
    });
  } catch (e) {
    updateWarn("could not open release page:", e && e.message);
  }
}

if (chrome.notifications) {
  chrome.notifications.onClicked.addListener((id) => {
    if (id === UPDATE_NOTIFICATION_ID) openUpdateReleasePage();
  });
  chrome.notifications.onButtonClicked.addListener((id) => {
    if (id === UPDATE_NOTIFICATION_ID) openUpdateReleasePage();
  });
}

// Re-apply the badge after a browser restart, before the network check runs.
function restoreUpdateBadge() {
  chrome.storage.local
    .get(["updateAvailable", "latestVersion"])
    .then((result) => {
      if (!result.updateAvailable) return;
      const remote = result.latestVersion;
      if (compareVersions(remote, chrome.runtime.getManifest().version) !== 1) return;
      setUpdateBadge(remote);
    })
    .catch((e) => updateWarn("could not restore badge:", e && e.message));
}

async function checkForUpdates() {
  const localVersion = chrome.runtime.getManifest().version;

  let response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPDATE_FETCH_TIMEOUT_MS);
  try {
    response = await fetch(UPDATE_URL + "?t=" + Date.now(), {
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (e) {
    updateWarn(
      "check skipped (network):",
      e && e.name === "AbortError" ? "timeout" : (e && e.message) || e,
    );
    return;
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    updateWarn("check skipped: HTTP", response.status);
    return;
  }

  let remote;
  try {
    remote = await response.json();
  } catch (e) {
    updateWarn("check skipped: response is not valid JSON");
    return;
  }

  const remoteVersion =
    remote && typeof remote.version === "string" ? remote.version.trim() : "";
  const order = compareVersions(remoteVersion, localVersion);
  if (order === null) {
    updateWarn(
      "check skipped: remote version missing or invalid:",
      JSON.stringify(remote && remote.version),
    );
    return;
  }

  if (order > 0) {
    chrome.storage.local.set({ updateAvailable: true, latestVersion: remoteVersion });
    setUpdateBadge(remoteVersion);

    let skipNotification = false;
    try {
      const stored = await chrome.storage.local.get("ichessNotifiedVersion");
      skipNotification = stored.ichessNotifiedVersion === remoteVersion;
    } catch (e) {
      skipNotification = true;
      updateWarn("could not read notification state; skipping this notification:", e && e.message);
    }

    if (!skipNotification) {
      // Remember the version only once Chrome confirms the notification was
      // created; a failed attempt must not suppress future attempts.
      const created = await notifyUpdateAvailable(localVersion, remoteVersion);
      if (created) {
        chrome.storage.local.set({ ichessNotifiedVersion: remoteVersion });
      }
    }
    updateLog(`update available: ${localVersion} -> ${remoteVersion}`);
    return;
  }

  if (order < 0) {
    updateLog(`remote ${remoteVersion} is older than installed ${localVersion}; ignoring`);
  }

  chrome.storage.local.set({ updateAvailable: false, latestVersion: remoteVersion });
  clearUpdateBadge();
}

function runUpdateCheck() {
  checkForUpdates().catch((e) => updateWarn("check failed:", e && e.message));
}

// Single named alarm: ensured once per service-worker start by the top-level
// call below, and only created when missing, so restarts never reset the
// six-hour schedule or create duplicates. The immediate check on install/startup
// covers the first run; this alarm only drives the repeats.
function ensureUpdateAlarm() {
  try {
    chrome.alarms.get(UPDATE_ALARM, (alarm) => {
      if (chrome.runtime.lastError) {
        updateWarn("alarm lookup failed:", chrome.runtime.lastError.message);
        return;
      }
      if (alarm) return;
      chrome.alarms.create(UPDATE_ALARM, { periodInMinutes: UPDATE_PERIOD_MINUTES });
      updateLog("periodic check scheduled every 6 hours");
    });
  } catch (e) {
    updateWarn("could not schedule the update check:", e && e.message);
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== UPDATE_ALARM) return;
  runUpdateCheck();
});

chrome.runtime.onInstalled.addListener(() => {
  runUpdateCheck();
});

chrome.runtime.onStartup.addListener(() => {
  runUpdateCheck();
});

restoreUpdateBadge();
ensureUpdateAlarm();
