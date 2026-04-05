import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { pickRuleMatch } = require("../src/tools/image-archiver/rule-engine");
const { DEFAULT_RULES } = require("../src/shared/image-archiver-config");

describe("rule engine", () => {
  it("prefers exact predicted type match over lower scoring rules", () => {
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

    expect(match.rule.id).toBe("main-image");
    expect(match.matchedBy).toBe("predicted-type");
  });

  it("returns null when confidence is below rule threshold", () => {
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

    expect(match).toBeNull();
  });
});
