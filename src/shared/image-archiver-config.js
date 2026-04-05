const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

const PROJECT_ROOT = path.resolve(__dirname, "..", "..");
const DATA_ROOT = path.join(PROJECT_ROOT, "data", "image-archiver");

const DEFAULT_APP_CONFIG = Object.freeze({
  archiveDir: path.join(DATA_ROOT, "archive"),
  reviewDir: path.join(DATA_ROOT, "review"),
  errorDir: path.join(DATA_ROOT, "error"),
  tempDir: path.join(DATA_ROOT, "temp"),
  jobsDir: path.join(DATA_ROOT, "jobs"),
  logDir: path.join(DATA_ROOT, "logs"),
  minConfidence: 0.8,
  renameStrategy: "timestamp-original",
  copyMode: "copy",
  ai: {
    baseUrl: "https://api.openai.com/v1",
    apiKey: "",
    model: "gpt-4.1-mini",
    systemPrompt:
      "You classify Amazon product images into structured ecommerce image categories. Return concise JSON only.",
    timeoutMs: 30000
  }
});

const DEFAULT_RULES = Object.freeze([
  { id: "main-image", name: "主图 / 白底图", enabled: true, priority: 100, targetFolder: "main-image", keywords: ["main", "hero", "white background", "white-bg", "主图", "白底图"], promptHints: ["main product image on white background", "amazon hero image"], allowedExtensions: [".jpg", ".jpeg", ".png", ".webp"], minConfidence: 0.8 },
  { id: "lifestyle", name: "场景图", enabled: true, priority: 90, targetFolder: "lifestyle", keywords: ["lifestyle", "scene", "usage", "场景", "模特", "使用场景"], promptHints: ["product used in a real scene", "human or context lifestyle shot"], allowedExtensions: [".jpg", ".jpeg", ".png", ".webp"], minConfidence: 0.72 },
  { id: "infographic", name: "卖点图 / 信息图", enabled: true, priority: 85, targetFolder: "infographic", keywords: ["infographic", "feature", "benefit", "卖点", "功能图", "信息图"], promptHints: ["text overlays describing features", "benefit callouts and icons"], allowedExtensions: [".jpg", ".jpeg", ".png", ".webp"], minConfidence: 0.72 },
  { id: "detail-closeup", name: "细节特写", enabled: true, priority: 80, targetFolder: "detail-closeup", keywords: ["detail", "closeup", "macro", "细节", "特写", "局部"], promptHints: ["zoomed detail or material close-up", "macro product detail"], allowedExtensions: [".jpg", ".jpeg", ".png", ".webp"], minConfidence: 0.68 },
  { id: "size-chart", name: "尺寸图 / 规格图", enabled: true, priority: 78, targetFolder: "size-chart", keywords: ["size", "dimension", "measurement", "尺码", "尺寸", "规格图"], promptHints: ["dimensions or size chart", "measurement diagram"], allowedExtensions: [".jpg", ".jpeg", ".png", ".webp"], minConfidence: 0.7 },
  { id: "packaging", name: "包装图", enabled: true, priority: 75, targetFolder: "packaging", keywords: ["package", "packaging", "box", "包装", "彩盒", "外箱"], promptHints: ["product packaging or box", "package contents"], allowedExtensions: [".jpg", ".jpeg", ".png", ".webp"], minConfidence: 0.68 },
  { id: "variation-swatch", name: "变体图", enabled: true, priority: 72, targetFolder: "variation-swatch", keywords: ["color", "swatch", "variant", "variation", "颜色", "款式", "变体"], promptHints: ["variant or color comparison", "swatches or options"], allowedExtensions: [".jpg", ".jpeg", ".png", ".webp"], minConfidence: 0.68 },
  { id: "certificate-or-doc", name: "证书 / 文档", enabled: true, priority: 65, targetFolder: "certificate-or-doc", keywords: ["certificate", "report", "manual", "认证", "证书", "说明书"], promptHints: ["certificate, instruction or report", "document style image"], allowedExtensions: [".jpg", ".jpeg", ".png", ".webp", ".pdf"], minConfidence: 0.65 }
]);

function getStorePaths(rootDir = PROJECT_ROOT) {
  const storeDir = path.join(rootDir, "data", "image-archiver", "store");
  return {
    rootDir,
    dataRoot: path.join(rootDir, "data", "image-archiver"),
    storeDir,
    appConfigPath: path.join(storeDir, "app-config.json"),
    rulesPath: path.join(storeDir, "rules.json")
  };
}

function ensureStore(rootDir = PROJECT_ROOT) {
  const paths = getStorePaths(rootDir);
  fs.mkdirSync(paths.storeDir, { recursive: true });

  if (!fs.existsSync(paths.appConfigPath)) {
    fs.writeFileSync(paths.appConfigPath, `${JSON.stringify(sanitizeAppConfig({}, rootDir), null, 2)}\n`, "utf8");
  }

  if (!fs.existsSync(paths.rulesPath)) {
    fs.writeFileSync(paths.rulesPath, `${JSON.stringify(sanitizeRules([], rootDir), null, 2)}\n`, "utf8");
  }

  const config = loadAppConfig(rootDir);
  const rules = loadRules(rootDir);
  ensureRuntimeDirectories(config);
  ensureRuleDirectories(rules, config);
  return paths;
}

function ensureRuntimeDirectories(config) {
  for (const dirPath of [config.archiveDir, config.reviewDir, config.errorDir, config.tempDir, config.jobsDir, config.logDir]) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function ensureRuleDirectories(rules, config) {
  for (const rule of rules) {
    fs.mkdirSync(path.join(config.archiveDir, rule.targetFolder), { recursive: true });
  }
}

function loadAppConfig(rootDir = PROJECT_ROOT) {
  const { appConfigPath } = getStorePaths(rootDir);
  const parsed = fs.existsSync(appConfigPath) ? JSON.parse(fs.readFileSync(appConfigPath, "utf8")) : {};
  return sanitizeAppConfig(parsed, rootDir);
}

function saveAppConfig(input, rootDir = PROJECT_ROOT) {
  ensureStore(rootDir);
  const config = sanitizeAppConfig(input, rootDir);
  fs.writeFileSync(getStorePaths(rootDir).appConfigPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  ensureRuntimeDirectories(config);
  return config;
}

function loadRules(rootDir = PROJECT_ROOT) {
  const { rulesPath } = getStorePaths(rootDir);
  const parsed = fs.existsSync(rulesPath) ? JSON.parse(fs.readFileSync(rulesPath, "utf8")) : [];
  return sanitizeRules(parsed, rootDir);
}

function saveRules(input, rootDir = PROJECT_ROOT) {
  ensureStore(rootDir);
  const rules = sanitizeRules(input, rootDir);
  fs.writeFileSync(getStorePaths(rootDir).rulesPath, `${JSON.stringify(rules, null, 2)}\n`, "utf8");
  ensureRuleDirectories(rules, loadAppConfig(rootDir));
  return rules;
}

function loadState(rootDir = PROJECT_ROOT) {
  ensureStore(rootDir);
  return { config: loadAppConfig(rootDir), rules: loadRules(rootDir) };
}

function sanitizeAppConfig(input, rootDir = PROJECT_ROOT) {
  const saved = input && typeof input === "object" ? input : {};
  const ai = saved.ai && typeof saved.ai === "object" ? saved.ai : {};
  const normalizedBaseUrl = normalizeAiBaseUrl(ai.baseUrl, ai.model);

  return {
    archiveDir: resolvePath(saved.archiveDir, DEFAULT_APP_CONFIG.archiveDir, rootDir),
    reviewDir: resolvePath(saved.reviewDir, DEFAULT_APP_CONFIG.reviewDir, rootDir),
    errorDir: resolvePath(saved.errorDir, DEFAULT_APP_CONFIG.errorDir, rootDir),
    tempDir: resolvePath(saved.tempDir, DEFAULT_APP_CONFIG.tempDir, rootDir),
    jobsDir: resolvePath(saved.jobsDir, DEFAULT_APP_CONFIG.jobsDir, rootDir),
    logDir: resolvePath(saved.logDir, DEFAULT_APP_CONFIG.logDir, rootDir),
    minConfidence: normalizeConfidence(saved.minConfidence, DEFAULT_APP_CONFIG.minConfidence),
    renameStrategy: saved.renameStrategy === "original" ? "original" : "timestamp-original",
    copyMode: saved.copyMode === "move" ? "move" : "copy",
    ai: {
      baseUrl: normalizedBaseUrl,
      apiKey: typeof ai.apiKey === "string" ? ai.apiKey.trim() : DEFAULT_APP_CONFIG.ai.apiKey,
      model: typeof ai.model === "string" && ai.model.trim() ? ai.model.trim() : DEFAULT_APP_CONFIG.ai.model,
      systemPrompt: typeof ai.systemPrompt === "string" && ai.systemPrompt.trim() ? ai.systemPrompt.trim() : DEFAULT_APP_CONFIG.ai.systemPrompt,
      timeoutMs: Number.isFinite(ai.timeoutMs) ? Math.max(1000, Math.round(ai.timeoutMs)) : DEFAULT_APP_CONFIG.ai.timeoutMs
    }
  };
}

function sanitizeRules(input) {
  const rules = Array.isArray(input) && input.length > 0 ? input : DEFAULT_RULES;
  return rules.map((rule, index) => sanitizeRule(rule, index)).sort((left, right) => right.priority - left.priority);
}

function sanitizeRule(rule, index) {
  const fallback = DEFAULT_RULES[index] || DEFAULT_RULES[0];
  const id = normalizeId(rule && rule.id, fallback.id || `rule-${index + 1}`);
  const targetFolder = sanitizeFolder(rule && rule.targetFolder, fallback.targetFolder);
  return {
    id,
    name: cleanString(rule && rule.name, fallback.name),
    enabled: rule && typeof rule.enabled === "boolean" ? rule.enabled : true,
    priority: Number.isFinite(rule && rule.priority) ? Math.round(rule.priority) : fallback.priority,
    targetFolder,
    keywords: normalizeStringArray(rule && rule.keywords, fallback.keywords || []),
    promptHints: normalizeStringArray(rule && rule.promptHints, fallback.promptHints || []),
    allowedExtensions: normalizeExtensions(rule && rule.allowedExtensions, fallback.allowedExtensions || [".jpg", ".jpeg", ".png", ".webp"]),
    minConfidence: normalizeConfidence(rule && rule.minConfidence, fallback.minConfidence || DEFAULT_APP_CONFIG.minConfidence)
  };
}

function normalizeId(value, fallback) {
  const source = typeof value === "string" && value.trim() ? value.trim() : fallback;
  return source.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || randomUUID();
}
function normalizeAiBaseUrl(baseUrl, model) {
  const fallback = DEFAULT_APP_CONFIG.ai.baseUrl;
  const normalized = String(baseUrl || fallback).trim().replace(/\/+$/, "") || fallback;
  const lowerUrl = normalized.toLowerCase();
  const lowerModel = String(model || "").toLowerCase();

  if (lowerUrl.includes("minimax") || lowerModel.includes("minimax")) {
    if (lowerUrl.includes("api.minimaxi.com")) {
      return "https://api.minimaxi.com/v1";
    }
    if (lowerUrl.includes("api.minimax.io")) {
      return "https://api.minimax.io/v1";
    }
    if (lowerUrl.includes("platform.minimaxi.com")) {
      return "https://api.minimaxi.com/v1";
    }
    if (lowerUrl.includes("platform.minimax.io")) {
      return "https://api.minimax.io/v1";
    }
    return "https://api.minimaxi.com/v1";
  }

  return normalized;
}
function sanitizeFolder(value, fallback) { return (typeof value === "string" && value.trim() ? value.trim() : fallback).replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "uncategorized"; }
function cleanString(value, fallback) { return typeof value === "string" && value.trim() ? value.trim() : fallback; }
function normalizeStringArray(values, fallback) { return (Array.isArray(values) ? values : fallback).filter((value) => typeof value === "string" && value.trim()).map((value) => value.trim()); }
function normalizeExtensions(values, fallback) { return normalizeStringArray(values, fallback).map((value) => value.toLowerCase()).map((value) => value.startsWith(".") ? value : `.${value}`); }
function normalizeConfidence(value, fallback) { if (!Number.isFinite(value)) { return fallback; } return Math.max(0, Math.min(1, Number(value))); }
function resolvePath(input, fallback, rootDir) { if (typeof input !== "string" || !input.trim()) { return fallback; } return path.isAbsolute(input) ? input : path.resolve(rootDir, input); }

module.exports = { DEFAULT_APP_CONFIG, DEFAULT_RULES, PROJECT_ROOT, DATA_ROOT, ensureRuleDirectories, ensureRuntimeDirectories, ensureStore, getStorePaths, loadAppConfig, loadRules, loadState, saveAppConfig, saveRules, sanitizeAppConfig, sanitizeRules };
