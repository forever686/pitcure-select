const { analyzeImageWithMiniMaxMcp, testMiniMaxMcpConnection } = require("./minimax-coding-plan-client");

function normalizeAiResult(input, fallbackReason = "AI returned no usable classification.") {
  const result = input && typeof input === "object" ? input : {};
  const confidence = Number.isFinite(result.confidence) ? Math.max(0, Math.min(1, result.confidence)) : 0;
  const tags = Array.isArray(result.tags)
    ? result.tags.filter((tag) => typeof tag === "string" && tag.trim()).map((tag) => tag.trim())
    : [];

  return {
    predictedType: typeof result.predictedType === "string" ? result.predictedType.trim() : "",
    confidence,
    reason: typeof result.reason === "string" && result.reason.trim() ? result.reason.trim() : fallbackReason,
    objectName: typeof result.objectName === "string" && result.objectName.trim() ? result.objectName.trim() : "",
    tags
  };
}

function coerceAiPayload(input, rawContent = "") {
  const source = input && typeof input === "object" ? input : {};
  const nested = source.result && typeof source.result === "object"
    ? source.result
    : source.data && typeof source.data === "object"
      ? source.data
      : source.output && typeof source.output === "object"
        ? source.output
        : source;

  const predictedType =
    nested.predictedType ||
    nested.predicted_type ||
    nested.category ||
    nested.label ||
    nested.classification ||
    "";

  const objectName =
    nested.objectName ||
    nested.object_name ||
    nested.name ||
    nested.subject ||
    "";

  const confidence =
    nested.confidence ??
    nested.score ??
    nested.probability ??
    0;

  const reason =
    nested.reason ||
    nested.analysis ||
    nested.explanation ||
    nested.description ||
    nested.message ||
    (typeof rawContent === "string" && rawContent.trim() ? rawContent.trim() : "");

  const tags =
    nested.tags ||
    nested.keywords ||
    nested.labels ||
    [];

  return {
    predictedType,
    confidence,
    reason,
    objectName,
    tags
  };
}

function extractJsonPayload(text) {
  const raw = String(text || "").trim();
  if (!raw) {
    throw new Error("Empty AI response.");
  }

  const candidates = [];
  const fencedMatches = [...raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gu)];
  for (const match of fencedMatches) {
    if (match[1] && match[1].trim()) {
      candidates.push(match[1].trim());
    }
  }

  candidates.push(raw.replace(/<think>[\s\S]*?<\/think>/gu, "").trim());
  candidates.push(raw);

  for (const candidate of candidates) {
    if (!candidate) continue;

    try {
      return JSON.parse(candidate);
    } catch {
      const relaxed = tryParseRelaxedJson(candidate);
      if (relaxed) {
        return relaxed;
      }
      const extracted = findFirstJsonObject(candidate);
      if (extracted) {
        try {
          return JSON.parse(extracted);
        } catch {
          const relaxedExtracted = tryParseRelaxedJson(extracted);
          if (relaxedExtracted) {
            return relaxedExtracted;
          }
        }
      }
    }
  }

  throw new Error(`No valid JSON object found in AI response: ${raw.slice(0, 120)}`);
}

function findFirstJsonObject(text) {
  const source = String(text || "");
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];

    if (start === -1) {
      if (char === "{") {
        start = index;
        depth = 1;
      }
      continue;
    }

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === "\"") {
        inString = false;
      }
      continue;
    }

    if (char === "\"") {
      inString = true;
      continue;
    }

    if (char === "{") {
      depth += 1;
      continue;
    }

    if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(start, index + 1);
      }
    }
  }

  return "";
}

function tryParseRelaxedJson(text) {
  const source = String(text || "").trim();
  if (!source) {
    return null;
  }

  const normalized = source
    .replace(/\bNone\b/gu, "null")
    .replace(/\bTrue\b/gu, "true")
    .replace(/\bFalse\b/gu, "false")
    .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/gu, (_, value) => `"${value.replace(/"/gu, '\\"')}"`);

  try {
    return JSON.parse(normalized);
  } catch {
    return null;
  }
}

function detectProvider(baseUrl, model) {
  const url = String(baseUrl || "").toLowerCase();
  const modelName = String(model || "").toLowerCase();
  if (url.includes("ollama")) return "ollama";
  if (url.includes("minimax") || modelName.includes("minimax")) return "minimax";
  return "openai";
}

function buildChatCompletionsUrl(baseUrl) {
  const normalized = String(baseUrl || "").replace(/\/+$/, "");
  return normalized.endsWith("/v1") ? `${normalized}/chat/completions` : `${normalized}/v1/chat/completions`;
}

function buildOpenAIRequest({ file, config, rules }) {
  const ruleSummary = rules.map((rule) => ({ id: rule.id, targetFolder: rule.targetFolder, name: rule.name, promptHints: rule.promptHints }));
  const imageUrl = file.analysisDataUrl || file.dataUrl;

  return {
    model: config.ai.model,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: config.ai.systemPrompt },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "Classify this Amazon product image into one known ecommerce category. Return only JSON with predictedType, confidence, reason, objectName, tags. Write reason, objectName, and tags in Simplified Chinese. Keep predictedType as the original category id. Categories: " + JSON.stringify(ruleSummary)
          },
          { type: "image_url", image_url: { url: imageUrl } }
        ]
      }
    ]
  };
}

function buildOllamaRequest({ file, config, rules }) {
  const ruleSummary = rules.map((rule) => ({ id: rule.id, targetFolder: rule.targetFolder, name: rule.name, promptHints: rule.promptHints }));
  const imageUrl = file.analysisDataUrl || file.dataUrl;

  return {
    model: config.ai.model,
    stream: false,
    format: "json",
    messages: [
      { role: "system", content: config.ai.systemPrompt },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "Classify this Amazon product image into one known ecommerce category. Return JSON with predictedType, confidence, reason, objectName, tags. Write reason, objectName, and tags in Simplified Chinese. Keep predictedType as the original category id. Categories: " + JSON.stringify(ruleSummary)
          },
          { type: "image_url", image_url: { url: imageUrl } }
        ]
      }
    ]
  };
}

function parseOllamaResponse(data) {
  const content = data.message?.content || "";
  try {
    return JSON.parse(content);
  } catch {
    return extractJsonPayload(content);
  }
}

async function classifyImage({ file, config, rules }) {
  const provider = detectProvider(config.ai.baseUrl, config.ai.model);

  if (provider !== "ollama" && !config.ai.apiKey) {
    return normalizeAiResult({ confidence: 0, reason: "AI API Key not configured.", tags: [] });
  }

  if (provider === "minimax") {
    const content = await analyzeImageWithMiniMaxMcp({ file, config, rules });
    const parsed = extractJsonPayload(content);
    return normalizeAiResult(coerceAiPayload(parsed, content), content);
  }

  let url;
  let body;
  const headers = { "Content-Type": "application/json" };

  if (provider === "ollama") {
    url = `${config.ai.baseUrl}/api/chat`;
    body = buildOllamaRequest({ file, config, rules });
  } else {
    url = buildChatCompletionsUrl(config.ai.baseUrl);
    body = buildOpenAIRequest({ file, config, rules });
    headers["Authorization"] = `Bearer ${config.ai.apiKey}`;
  }

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(config.ai.timeoutMs)
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`AI request failed with ${response.status}: ${text.slice(0, 200)}`);
  }

  const data = await response.json();

  if (provider === "ollama") {
    return normalizeAiResult(parseOllamaResponse(data));
  }

  let content =
    data.choices?.[0]?.message?.content ||
    data.choices?.[0]?.message?.reasoning_details?.map((detail) => detail.text).join("\n") ||
    data.output_text ||
    data.content ||
    "";

  if (Array.isArray(content)) {
    content = content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part.text === "string") return part.text;
        return "";
      })
      .join("\n");
  }

  return normalizeAiResult(extractJsonPayload(content));
}

async function testAiConnection(config) {
  const provider = detectProvider(config.ai.baseUrl, config.ai.model);

  if (provider !== "ollama" && !config.ai.apiKey) {
    return { ok: false, message: "API Key 未填写。" };
  }

  try {
    if (provider === "minimax") {
      const content = await testMiniMaxMcpConnection(config);
      extractJsonPayload(content);
      return { ok: true, message: `连接成功，模型 ${config.ai.model} 可用 (${provider} / MCP)。` };
    }

    let url;
    let body;
    const headers = { "Content-Type": "application/json" };

    if (provider === "ollama") {
      url = `${config.ai.baseUrl}/api/chat`;
      body = {
        model: config.ai.model,
        messages: [{ role: "user", content: "Reply with JSON: {\"status\":\"ok\"}" }],
        stream: false
      };
    } else {
      url = buildChatCompletionsUrl(config.ai.baseUrl);
      body = {
        model: config.ai.model,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "Return JSON only." },
          { role: "user", content: "Reply with JSON: {\"status\":\"ok\"}" }
        ]
      };
      headers["Authorization"] = `Bearer ${config.ai.apiKey}`;
    }

    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.ai.timeoutMs)
    });

    if (!response.ok) {
      const text = await response.text();
      return { ok: false, message: `连接失败：HTTP ${response.status}${text ? ` - ${text.slice(0, 160)}` : ""}` };
    }

    const data = await response.json();

    if (provider === "ollama") {
      parseOllamaResponse(data);
    } else {
      const content = data.choices?.[0]?.message?.content || data.output_text || data.content || "";
      extractJsonPayload(content);
    }

    return { ok: true, message: `连接成功，模型 ${config.ai.model} 可用 (${provider})。` };
  } catch (error) {
    return { ok: false, message: `连接失败：${error.message}` };
  }
}

module.exports = {
  buildChatCompletionsUrl,
  buildRequestBody: buildOpenAIRequest,
  classifyImage,
  coerceAiPayload,
  extractJsonPayload,
  normalizeAiResult,
  testAiConnection
};
