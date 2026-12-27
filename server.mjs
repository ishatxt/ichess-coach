import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".bzp": "application/octet-stream",
  ".woff2": "font/woff2",
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
  let reqUrl;
  let pathname;
  try {
    reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    pathname = decodeURIComponent(reqUrl.pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Bad Request");
  }

  if (pathname === "/api/health") {
    return sendJson(res, 200, { ok: true, name: "ichess-coach" });
  }

  if (pathname === "/api/status") {
    try {
      const manifest = JSON.parse(
        fs.readFileSync(path.join(__dirname, "manifest.json"), "utf8"),
      );
      const checks = {
        offscreenHtml: fs.existsSync(path.join(__dirname, "offscreen/offscreen.html")),
        offscreenJs: fs.existsSync(path.join(__dirname, "offscreen/offscreen.js")),
        lruCache: fs.existsSync(path.join(__dirname, "offscreen/lru-cache.js")),
        daemonClient: fs.existsSync(path.join(__dirname, "offscreen/daemon-client.js")),
        daemonCargo: fs.existsSync(path.join(__dirname, "daemon/Cargo.toml")),
        daemonMain: fs.existsSync(path.join(__dirname, "daemon/src/main.rs")),
        uiShell: fs.existsSync(path.join(__dirname, "scripts/ui-shell.js")),
        workerPool: fs.existsSync(path.join(__dirname, "pgn/worker-pool.js")),
        komodoJs: fs.existsSync(path.join(__dirname, "engine/komodo.js")),
        komodoWasm: fs.existsSync(path.join(__dirname, "engine/komodo.wasm")),
        torchJs: fs.existsSync(path.join(__dirname, "engine/torch.js")),
        torchWasm: fs.existsSync(path.join(__dirname, "engine/torch.wasm")),
        pgnPage: fs.existsSync(path.join(__dirname, "pgn/index.html")),
        overlayPage: fs.existsSync(path.join(__dirname, "overlay/index.html")),
      };
      return sendJson(res, 200, {
        name: manifest.name,
        version: manifest.version,
        manifestVersion: manifest.manifest_version,
        checks,
      });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message });
    }
  }

  let safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  if (safePath === "/" || safePath === "") {
    safePath = "/index.html";
  }

  let filePath = path.join(__dirname, safePath);

  if (!filePath.startsWith(__dirname + path.sep) && filePath !== __dirname) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Forbidden");
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, "index.html");
  }

  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Not found");
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";

  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
  });
  if (req.method === "HEAD") {
    return res.end();
  }
  const stream = fs.createReadStream(filePath);
  stream.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Internal Server Error");
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
});

server.on("error", (err) => {
  console.error("Failed to start iChess preview server:", err);
  process.exit(1);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}

server.listen(PORT, HOST, () => {
  console.log(`iChess preview server running at http://localhost:${PORT}`);
});
