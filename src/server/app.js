const fs = require("fs");
const path = require("path");
const http = require("http");
const { URL } = require("url");
const { loadAppConfig, loadRules, saveAppConfig, saveRules, ensureStore, PROJECT_ROOT, sanitizeAppConfig } = require("../shared/image-archiver-config");
const { analyzeImages, archiveImages } = require("../tools/image-archiver/archive-service");
const { loadJob, loadRecentLogs } = require("../tools/image-archiver/job-store");
const { testAiConnection } = require("../tools/image-archiver/ai-client");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function startServer(options = {}) {
  const rootDir = options.rootDir || PROJECT_ROOT;
  const port = options.port || 3210;
  ensureStore(rootDir);

  const server = http.createServer((request, response) => {
    handleRequest({ request, response, rootDir }).catch((error) => {
      sendJson(response, 500, { error: error.message || "Internal server error." });
    });
  });

  server.listen(port, () => {
    console.log(`Picture Select running at http://127.0.0.1:${port}`);
  });

  return server;
}

async function handleRequest({ request, response, rootDir }) {
  const url = new URL(request.url, "http://127.0.0.1");

  if (url.pathname.startsWith("/api/")) {
    await handleApiRequest({ request, response, url, rootDir });
    return;
  }

  await serveStatic({ response, rootDir, pathname: url.pathname });
}

async function handleApiRequest({ request, response, url, rootDir }) {
  if (request.method === "GET" && url.pathname === "/api/config") {
    sendJson(response, 200, { config: loadAppConfig(rootDir) });
    return;
  }

  if (request.method === "PUT" && url.pathname === "/api/config") {
    const body = await readJsonBody(request);
    sendJson(response, 200, { config: saveAppConfig(body.config || {}, rootDir) });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/config/test") {
    const body = await readJsonBody(request);
    const candidateConfig = sanitizeAppConfig(body.config || {}, rootDir);
    const result = await testAiConnection(candidateConfig);
    sendJson(response, 200, result);
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/rules") {
    sendJson(response, 200, { rules: loadRules(rootDir) });
    return;
  }

  if (request.method === "PUT" && url.pathname === "/api/rules") {
    const body = await readJsonBody(request);
    sendJson(response, 200, { rules: saveRules(body.rules || [], rootDir) });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/images/analyze") {
    const body = await readJsonBody(request);
    const job = await analyzeImages({ files: body.files || [], config: loadAppConfig(rootDir), rules: loadRules(rootDir) });
    sendJson(response, 200, { job });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/images/archive") {
    const body = await readJsonBody(request);
    const job = archiveImages({ jobId: body.jobId, items: body.items || [], config: loadAppConfig(rootDir), rules: loadRules(rootDir) });
    sendJson(response, 200, { job });
    return;
  }

  if (request.method === "GET" && url.pathname.startsWith('/api/jobs/')) {
    const jobId = decodeURIComponent(url.pathname.slice('/api/jobs/'.length));
    const job = loadJob(loadAppConfig(rootDir), jobId);
    if (!job) {
      sendJson(response, 404, { error: 'Job not found.' });
      return;
    }
    sendJson(response, 200, { job });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/logs") {
    sendJson(response, 200, { logs: loadRecentLogs(loadAppConfig(rootDir), 5) });
    return;
  }

  sendJson(response, 404, { error: "Not found." });
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalLength = 0;

    request.on("data", (chunk) => {
      totalLength += chunk.length;
      if (totalLength > 30 * 1024 * 1024) {
        reject(new Error("Payload too large."));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });

    request.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(new Error("Invalid JSON body."));
      }
    });

    request.on("error", reject);
  });
}

async function serveStatic({ response, rootDir, pathname }) {
  const publicDir = path.join(rootDir, "public");
  const normalizedPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.join(publicDir, normalizedPath.replace(/^\/+/, ""));

  if (!filePath.startsWith(publicDir) || !fs.existsSync(filePath)) {
    sendJson(response, 404, { error: "Not found." });
    return;
  }

  response.writeHead(200, { "Content-Type": MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(response);
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(`${JSON.stringify(payload)}\n`);
}

module.exports = {
  handleRequest,
  readJsonBody,
  startServer
};
