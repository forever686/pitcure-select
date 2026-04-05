const path = require("path");
const { randomUUID } = require("crypto");
const { classifyImage, normalizeAiResult } = require("./ai-client");
const { copyOrMoveFile, createUniqueDestination, writeTempAsset } = require("./file-utils");
const { appendLog, loadJob, saveJob } = require("./job-store");
const { pickRuleMatch } = require("./rule-engine");

async function analyzeImages({ files, config, rules }) {
  const jobId = randomUUID();
  const createdAt = new Date().toISOString();
  const items = [];

  for (const file of files) {
    const extension = path.extname(file.name).toLowerCase();
    const tempPath = writeTempAsset(file, config.tempDir, jobId);
    let aiResult;

    try {
      aiResult = await classifyImage({ file: { ...file, tempPath }, config, rules });
    } catch (error) {
      aiResult = normalizeAiResult({ confidence: 0, reason: error.message, tags: [] }, error.message);
    }

    const matched = pickRuleMatch({ fileName: file.name, extension, aiResult, rules, globalMinConfidence: config.minConfidence });
    const selectedRule = matched ? matched.rule : null;

    items.push({
      id: randomUUID(),
      originalName: file.name,
      mimeType: file.type || "application/octet-stream",
      previewDataUrl: file.previewDataUrl || file.analysisDataUrl || file.dataUrl,
      tempPath,
      extension,
      status: selectedRule ? "ready_to_archive" : "review_required",
      ai: aiResult,
      matchedRuleId: selectedRule ? selectedRule.id : null,
      selectedRuleId: selectedRule ? selectedRule.id : "",
      selectedTargetFolder: selectedRule ? selectedRule.targetFolder : "",
      matchReason: matched ? `Matched rule ${selectedRule.name} via ${matched.matchedBy}.` : aiResult.reason || "No rule matched."
    });
  }

  const job = {
    id: jobId,
    createdAt,
    updatedAt: createdAt,
    status: items.every((item) => item.status === "ready_to_archive") ? "classified" : "review_required",
    items
  };

  saveJob(config, job);
  appendLog(config, { type: "job-analyzed", jobId, at: createdAt, counts: summarizeStatuses(items) });
  return job;
}

function archiveImages({ jobId, items, config, rules }) {
  const job = loadJob(config, jobId);
  if (!job) {
    throw new Error("Job not found.");
  }

  const incomingMap = new Map((Array.isArray(items) ? items : []).map((item) => [item.id, item]));

  for (const item of job.items) {
    const override = incomingMap.get(item.id) || {};
    const selectedRuleId = typeof override.selectedRuleId === "string" ? override.selectedRuleId : item.selectedRuleId;
    const selectedRule = rules.find((rule) => rule.id === selectedRuleId) || null;
    const selectedTargetFolder = typeof override.selectedTargetFolder === "string" && override.selectedTargetFolder.trim() ? override.selectedTargetFolder.trim() : selectedRule ? selectedRule.targetFolder : item.selectedTargetFolder;

    item.selectedRuleId = selectedRule ? selectedRule.id : "";
    item.selectedTargetFolder = selectedTargetFolder;

    if (!selectedTargetFolder) {
      item.status = "review_required";
      item.archiveReason = "No target folder selected.";
      continue;
    }

    const destinationPath = createUniqueDestination(item.originalName, path.join(config.archiveDir, selectedTargetFolder), config.renameStrategy);

    try {
      copyOrMoveFile(item.tempPath, destinationPath, config.copyMode);
      item.status = "archived";
      item.destinationPath = destinationPath;
      item.archiveReason = `Archived to ${selectedTargetFolder}.`;
    } catch (error) {
      item.status = "failed";
      item.archiveReason = error.message;
    }
  }

  job.updatedAt = new Date().toISOString();
  job.status = job.items.every((item) => item.status === "archived") ? "archived" : job.items.some((item) => item.status === "failed") ? "failed" : "partial";
  saveJob(config, job);
  appendLog(config, { type: "job-archived", jobId: job.id, at: job.updatedAt, counts: summarizeStatuses(job.items) });
  return job;
}

function summarizeStatuses(items) {
  return items.reduce((summary, item) => {
    summary[item.status] = (summary[item.status] || 0) + 1;
    return summary;
  }, {});
}

module.exports = {
  analyzeImages,
  archiveImages,
  summarizeStatuses
};
