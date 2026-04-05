import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { archiveImages } = require("../src/tools/image-archiver/archive-service");
const { sanitizeAppConfig, sanitizeRules, DEFAULT_RULES } = require("../src/shared/image-archiver-config");
const { saveJob } = require("../src/tools/image-archiver/job-store");

const tempRoots = [];

function createTempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "picture-select-"));
  tempRoots.push(root);
  return root;
}

afterEach(() => {
  while (tempRoots.length > 0) {
    fs.rmSync(tempRoots.pop(), { recursive: true, force: true });
  }
});

describe("archive service", () => {
  it("copies files into the selected target folder without overwriting", () => {
    const root = createTempRoot();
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

    expect(archived.items[0].status).toBe("archived");
    expect(fs.existsSync(archived.items[0].destinationPath)).toBe(true);
    expect(fs.existsSync(tempAsset)).toBe(true);
  });
});
