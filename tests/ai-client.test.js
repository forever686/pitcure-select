import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { buildChatCompletionsUrl, extractJsonPayload, normalizeAiResult } = require("../src/tools/image-archiver/ai-client");
const { buildUnderstandImagePrompt, resolveMiniMaxApiHost } = require("../src/tools/image-archiver/minimax-coding-plan-client");

describe("ai client helpers", () => {
  it("extracts fenced json payloads", () => {
    const parsed = extractJsonPayload('```json\n{"predictedType":"main-image","confidence":0.9,"reason":"white background","tags":["white background"]}\n```');
    expect(parsed.predictedType).toBe("main-image");
    expect(parsed.confidence).toBe(0.9);
  });

  it("parses python-style dict payloads", () => {
    const parsed = extractJsonPayload("{'status': 'ok', 'confidence': 0.9, 'tags': ['white background']}");
    expect(parsed.status).toBe("ok");
    expect(parsed.confidence).toBe(0.9);
    expect(parsed.tags).toEqual(["white background"]);
  });

  it("normalizes incomplete ai responses", () => {
    expect(normalizeAiResult({ predictedType: "lifestyle", confidence: 2, tags: [" scene "] })).toEqual({
      predictedType: "lifestyle",
      confidence: 1,
      reason: "AI returned no usable classification.",
      objectName: "",
      tags: ["scene"]
    });
  });

  it("builds chat completions urls for compatible providers", () => {
    expect(buildChatCompletionsUrl("https://api.minimaxi.com")).toBe("https://api.minimaxi.com/v1/chat/completions");
    expect(buildChatCompletionsUrl("https://api.openai.com/v1")).toBe("https://api.openai.com/v1/chat/completions");
  });

  it("builds a structured minimax image-understanding prompt", () => {
    const prompt = buildUnderstandImagePrompt([
      { id: "main-image", targetFolder: "main-image", name: "主图", promptHints: ["white background"] }
    ]);

    expect(prompt).toContain("\"predictedType\"");
    expect(prompt).toContain("\"main-image\"");
  });

  it("derives minimax api host from a v1 base url", () => {
    expect(resolveMiniMaxApiHost("https://api.minimaxi.com/v1")).toBe("https://api.minimaxi.com");
  });
});
