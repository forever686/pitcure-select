const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { DEFAULT_APP_CONFIG, DEFAULT_RULES, sanitizeAppConfig, sanitizeRules } = require("../src/shared/image-archiver-config");
const { pickRuleMatch } = require("../src/tools/image-archiver/rule-engine");
const { buildChatCompletionsUrl, coerceAiPayload, extractJsonPayload, normalizeAiResult } = require("../src/tools/image-archiver/ai-client");
const { archiveImages } = require("../src/tools/image-archiver/archive-service");
const { saveJob } = require("../src/tools/image-archiver/job-store");
const { writeTempAsset } = require("../src/tools/image-archiver/file-utils");

function run(name, fn) {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    console.error(error.stack || error.message);
    process.exitCode = 1;
  }
}

run("sanitizeAppConfig resolves and clamps values", () => {
  const config = sanitizeAppConfig(
    {
      archiveDir: "./archive-demo",
      minConfidence: 1.5,
      ai: {
        baseUrl: "https://api.example.com///",
        timeoutMs: 500
      }
    },
    "D:\\workspace\\demo"
  );

  assert.strictEqual(config.archiveDir, path.resolve("D:\\workspace\\demo", "archive-demo"));
  assert.strictEqual(config.minConfidence, 1);
  assert.strictEqual(config.ai.baseUrl, "https://api.example.com");
  assert.strictEqual(config.ai.timeoutMs, 1000);
});

run("sanitizeAppConfig normalizes minimax base urls", () => {
  const config = sanitizeAppConfig(
    {
      ai: {
        baseUrl: "https://api.minimaxi.com///",
        model: "MiniMax-M2.7"
      }
    },
    "D:\\workspace\\demo"
  );

  assert.strictEqual(config.ai.baseUrl, "https://api.minimaxi.com/v1");
});

run("sanitizeRules normalizes rule fields", () => {
  const rules = sanitizeRules([
    {
      id: " Main Hero ",
      name: "主图",
      targetFolder: "Main Folder",
      priority: "bad",
      keywords: [" hero ", "主图"],
      promptHints: ["white background"],
      allowedExtensions: ["jpg", ".png"],
      minConfidence: 0.88
    }
  ]);

  assert.deepStrictEqual(rules[0], {
    id: "main-hero",
    name: "主图",
    enabled: true,
    priority: DEFAULT_RULES[0].priority,
    targetFolder: "Main-Folder",
    keywords: ["hero", "主图"],
    promptHints: ["white background"],
    allowedExtensions: [".jpg", ".png"],
    minConfidence: 0.88
  });
});

run("pickRuleMatch prefers exact predicted type", () => {
  const match = pickRuleMatch({
    fileName: "sku-main.jpg",
    extension: ".jpg",
    aiResult: {
      predictedType: "main-image",
      confidence: 0.92,
      reason: "main product image on white background",
      tags: ["white background"]
    },
    rules: DEFAULT_RULES,
    globalMinConfidence: 0.8
  });

  assert.strictEqual(match.rule.id, "main-image");
  assert.strictEqual(match.matchedBy, "predicted-type");
});

run("pickRuleMatch returns null below threshold", () => {
  const match = pickRuleMatch({
    fileName: "scene.jpg",
    extension: ".jpg",
    aiResult: {
      predictedType: "lifestyle",
      confidence: 0.3,
      reason: "product in a scene",
      tags: ["scene"]
    },
    rules: DEFAULT_RULES,
    globalMinConfidence: 0.8
  });

  assert.strictEqual(match, null);
});

run("extractJsonPayload handles fenced payloads", () => {
  const parsed = extractJsonPayload('```json\n{"predictedType":"main-image","confidence":0.9,"reason":"white background","tags":["white background"]}\n```');
  assert.strictEqual(parsed.predictedType, "main-image");
  assert.strictEqual(parsed.confidence, 0.9);
});

run("extractJsonPayload ignores think blocks and parses embedded json", () => {
  const parsed = extractJsonPayload('<think>\nThinking...\n</think>\n{"predictedType":"main-image","confidence":0.9,"reason":"white background","tags":["white background"]}');
  assert.strictEqual(parsed.predictedType, "main-image");
  assert.strictEqual(parsed.confidence, 0.9);
});

run("extractJsonPayload handles python-style dict strings", () => {
  const parsed = extractJsonPayload("{'status': 'ok', 'confidence': 0.9, 'tags': ['white background']}");
  assert.strictEqual(parsed.status, "ok");
  assert.strictEqual(parsed.confidence, 0.9);
  assert.deepStrictEqual(parsed.tags, ["white background"]);
});

run("normalizeAiResult fills defaults", () => {
  assert.deepStrictEqual(normalizeAiResult({ predictedType: "lifestyle", confidence: 2, tags: [" scene "] }), {
    predictedType: "lifestyle",
    confidence: 1,
    reason: "AI returned no usable classification.",
    objectName: "",
    tags: ["scene"]
  });
});

run("coerceAiPayload maps nested minimax-style payloads", () => {
  assert.deepStrictEqual(coerceAiPayload({
    result: {
      category: "main-image",
      score: 0.91,
      message: "white background product shot",
      name: "storage box",
      labels: ["white background", "box"]
    }
  }), {
    predictedType: "main-image",
    confidence: 0.91,
    reason: "white background product shot",
    objectName: "storage box",
    tags: ["white background", "box"]
  });
});

run("buildChatCompletionsUrl supports /v1 and non-/v1 base urls", () => {
  assert.strictEqual(buildChatCompletionsUrl("https://api.minimaxi.com"), "https://api.minimaxi.com/v1/chat/completions");
  assert.strictEqual(buildChatCompletionsUrl("https://api.openai.com/v1"), "https://api.openai.com/v1/chat/completions");
});

run("archiveImages copies files without removing temp file", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "picture-select-"));
  const config = sanitizeAppConfig({
    archiveDir: "./archive",
    reviewDir: "./review",
    errorDir: "./error",
    tempDir: "./temp",
    jobsDir: "./jobs",
    logDir: "./logs",
    copyMode: "copy"
  }, root);
  const rules = sanitizeRules(DEFAULT_RULES, root);

  fs.mkdirSync(config.tempDir, { recursive: true });
  const tempAsset = path.join(config.tempDir, "demo.jpg");
  fs.writeFileSync(tempAsset, "demo");

  saveJob(config, {
    id: "job-1",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: "classified",
    items: [
      { id: "item-1", originalName: "demo.jpg", tempPath: tempAsset, status: "ready_to_archive", selectedRuleId: "main-image", selectedTargetFolder: "main-image" }
    ]
  });

  const archived = archiveImages({
    jobId: "job-1",
    items: [{ id: "item-1", selectedRuleId: "main-image", selectedTargetFolder: "main-image" }],
    config,
    rules
  });

  assert.strictEqual(archived.items[0].status, "archived");
  assert.strictEqual(fs.existsSync(archived.items[0].destinationPath), true);
  assert.strictEqual(fs.existsSync(tempAsset), true);

  fs.rmSync(root, { recursive: true, force: true });
});

run("writeTempAsset preserves original data payload", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "picture-select-"));
  const tempDir = path.join(root, "temp");
  const originalBuffer = Buffer.from("original-png-binary");
  const originalDataUrl = `data:image/png;base64,${originalBuffer.toString("base64")}`;

  const tempPath = writeTempAsset({
    name: "sample.png",
    dataUrl: originalDataUrl
  }, tempDir, "job-raw");

  assert.strictEqual(path.extname(tempPath), ".png");
  assert.deepStrictEqual(fs.readFileSync(tempPath), originalBuffer);

  fs.rmSync(root, { recursive: true, force: true });
});

if (process.exitCode) {
  process.exit(process.exitCode);
}

