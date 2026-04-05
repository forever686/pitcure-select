import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { DEFAULT_APP_CONFIG, DEFAULT_RULES, sanitizeAppConfig, sanitizeRules } = require("../src/shared/image-archiver-config");

describe("image archiver config", () => {
  it("sanitizes app config and resolves archive directory", () => {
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

    expect(config.archiveDir).toBe(path.resolve("D:\\workspace\\demo", "archive-demo"));
    expect(config.minConfidence).toBe(1);
    expect(config.ai.baseUrl).toBe("https://api.example.com");
    expect(config.ai.timeoutMs).toBe(DEFAULT_APP_CONFIG.ai.timeoutMs);
  });

  it("normalizes minimax base urls to the official v1 endpoint", () => {
    const config = sanitizeAppConfig(
      {
        ai: {
          baseUrl: "https://api.minimaxi.com///",
          model: "MiniMax-M2.7"
        }
      },
      "D:\\workspace\\demo"
    );

    expect(config.ai.baseUrl).toBe("https://api.minimaxi.com/v1");
  });

  it("sanitizes rules with required visual fields", () => {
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

    expect(rules[0]).toEqual({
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
});
