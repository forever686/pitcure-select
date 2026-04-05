const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const DEFAULT_COMMAND = "uvx";
const DEFAULT_ARGS = ["minimax-coding-plan-mcp", "-y"];
const DEFAULT_PROTOCOL_VERSION = "2024-11-05";
const TEST_IMAGE_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function ensureWritableUvCacheDir() {
  const cacheDir = path.join(process.cwd(), "data", "image-archiver", "uv-cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  return cacheDir;
}

function ensureWritableUvToolDir() {
  const toolDir = path.join(process.cwd(), "data", "image-archiver", "uv-tools");
  fs.mkdirSync(toolDir, { recursive: true });
  return toolDir;
}

function resolveMiniMaxApiHost(baseUrl) {
  const normalized = String(baseUrl || "").trim().replace(/\/+$/, "");
  return normalized.replace(/\/v1$/u, "") || "https://api.minimaxi.com";
}

function resolveMcpCommand() {
  const command = process.env.MINIMAX_MCP_COMMAND || DEFAULT_COMMAND;
  const envArgs = typeof process.env.MINIMAX_MCP_ARGS === "string" && process.env.MINIMAX_MCP_ARGS.trim()
    ? process.env.MINIMAX_MCP_ARGS.split(/\s+/u).filter(Boolean)
    : DEFAULT_ARGS;
  return { command, args: envArgs };
}

function encodeMessage(payload) {
  return Buffer.from(`${JSON.stringify(payload)}\n`, "utf8");
}

function buildUnderstandImagePrompt(rules) {
  const ruleSummary = (Array.isArray(rules) ? rules : []).map((rule) => ({
    id: rule.id,
    targetFolder: rule.targetFolder,
    name: rule.name,
    promptHints: rule.promptHints
  }));

  return (
    "Analyze this ecommerce product image and return ONLY a JSON object with keys " +
    "\"predictedType\", \"confidence\", \"reason\", \"objectName\", \"tags\". " +
    "Use predictedType from one of these categories when possible: " +
    JSON.stringify(ruleSummary) + ". " +
    "Write reason, objectName, and tags in Simplified Chinese. " +
    "Keep predictedType as the original category id. " +
    "If uncertain, set predictedType to an empty string and explain why in Simplified Chinese."
  );
}

function extractToolText(result) {
  const parts = Array.isArray(result && result.content) ? result.content : [];
  return parts
    .map((part) => {
      if (!part || typeof part !== "object") return "";
      if (typeof part.text === "string") return part.text;
      if (typeof part.content === "string") return part.content;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function createTestImageFile() {
  const dirPath = fs.mkdtempSync(path.join(os.tmpdir(), "picture-select-minimax-"));
  const filePath = path.join(dirPath, "probe.png");
  fs.writeFileSync(filePath, Buffer.from(TEST_IMAGE_BASE64, "base64"));
  return { dirPath, filePath };
}

async function callMiniMaxMcpTool({ config, toolName, toolArguments, timeoutMs }) {
  const { command, args } = resolveMcpCommand();
  const imageSource = toolArguments.image_source || toolArguments.image_url || "";
  const resourcePath = typeof imageSource === "string" && path.isAbsolute(imageSource)
    ? imageSource
    : process.cwd();
  const uvCacheDir = ensureWritableUvCacheDir();
  const uvToolDir = ensureWritableUvToolDir();

  const child = spawn(command, args, {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    env: {
      ...process.env,
      MINIMAX_API_KEY: config.ai.apiKey,
      MINIMAX_API_HOST: resolveMiniMaxApiHost(config.ai.baseUrl),
      MINIMAX_MCP_BASE_PATH: path.dirname(resourcePath),
      MINIMAX_API_RESOURCE_MODE: path.isAbsolute(imageSource) ? "local" : "url",
      UV_CACHE_DIR: uvCacheDir,
      UV_TOOL_DIR: uvToolDir
    }
  });

  let settled = false;
  let nextId = 1;
  const pending = new Map();
  const stderr = [];
  let stdoutBuffer = "";

  const cleanup = () => {
    if (!child.killed) {
      child.kill();
    }
  };

  const failPending = (error) => {
    for (const waiter of pending.values()) {
      waiter.reject(error);
    }
    pending.clear();
  };

  const parseStdout = () => {
    while (true) {
      const newlineIndex = stdoutBuffer.indexOf("\n");
      if (newlineIndex === -1) return;

      const line = stdoutBuffer.slice(0, newlineIndex).trim();
      stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);
      if (!line) {
        continue;
      }

      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }

      if (message && Object.prototype.hasOwnProperty.call(message, "id") && pending.has(message.id)) {
        const waiter = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) {
          waiter.reject(new Error(message.error.message || "MiniMax MCP request failed."));
        } else {
          waiter.resolve(message.result);
        }
      }
    }
  };

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdoutBuffer += chunk;
    parseStdout();
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => stderr.push(chunk));

  const exitPromise = new Promise((_, reject) => {
    child.once("error", (error) => {
      reject(new Error(`Failed to start MiniMax MCP command "${command}": ${error.message}`));
    });
    child.once("exit", (code, signal) => {
      if (!settled) {
        const details = stderr.join("").trim();
        reject(new Error(`MiniMax MCP exited before completing (code=${code}, signal=${signal || "none"}).${details ? ` ${details}` : ""}`));
      }
    });
  });

  const request = (method, params) => {
    const id = nextId++;
    const payload = { jsonrpc: "2.0", id, method, params };
    const resultPromise = new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
    });
    child.stdin.write(encodeMessage(payload));
    return resultPromise;
  };

  const notify = (method, params) => {
    child.stdin.write(encodeMessage({ jsonrpc: "2.0", method, params }));
  };

  let clearTimer = null;
  const timerPromise = new Promise((_, reject) => {
    const timeout = setTimeout(() => {
      const details = stderr.join("").trim();
      reject(new Error(`MiniMax MCP request timed out after ${timeoutMs}ms.${details ? ` ${details}` : ""}`));
    }, timeoutMs);
    clearTimer = () => clearTimeout(timeout);
  });

  try {
    const runPromise = (async () => {
      await request("initialize", {
        protocolVersion: DEFAULT_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "picture-select", version: "0.2.0" }
      });
      notify("notifications/initialized", {});
      const result = await request("tools/call", {
        name: toolName,
        arguments: toolArguments
      });
      settled = true;
      return result;
    })();

    const result = await Promise.race([runPromise, exitPromise, timerPromise]);
    return result;
  } finally {
    if (typeof clearTimer === "function") {
      clearTimer();
    }
    failPending(new Error("MiniMax MCP request was interrupted."));
    cleanup();
  }
}

async function analyzeImageWithMiniMaxMcp({ file, config, rules }) {
  if (!file || !file.tempPath) {
    throw new Error("MiniMax MCP requires a local image file path.");
  }

  const result = await callMiniMaxMcpTool({
    config,
    toolName: "understand_image",
    toolArguments: {
      prompt: buildUnderstandImagePrompt(rules),
      image_source: file.tempPath
    },
    timeoutMs: config.ai.timeoutMs
  });

  return extractToolText(result);
}

async function testMiniMaxMcpConnection(config) {
  const probe = createTestImageFile();
  try {
    const result = await callMiniMaxMcpTool({
      config,
      toolName: "understand_image",
      toolArguments: {
        prompt: "Reply with JSON only: {\"status\":\"ok\"}",
        image_source: probe.filePath
      },
      timeoutMs: config.ai.timeoutMs
    });
    return extractToolText(result);
  } finally {
    fs.rmSync(probe.dirPath, { recursive: true, force: true });
  }
}

module.exports = {
  analyzeImageWithMiniMaxMcp,
  buildUnderstandImagePrompt,
  extractToolText,
  resolveMiniMaxApiHost,
  resolveMcpCommand,
  testMiniMaxMcpConnection
};
